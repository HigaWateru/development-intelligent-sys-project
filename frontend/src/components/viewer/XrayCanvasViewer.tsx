import { useEffect, useRef, useState } from "react";
import { AlertTriangle, FileImage, Loader2, Upload } from "lucide-react";
import { formatFileSize } from "../../lib/formatters";
import type { DicomMetadata } from "../../types";
import { DicomMetadataStrip } from "./DicomMetadataStrip";
import { PacsControlsToolbar } from "./PacsControlsToolbar";
import { XrayDropzone } from "./XrayDropzone";

const MAX_DICOM_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".dcm", ".png", ".jpg", ".jpeg"];

interface XrayCanvasViewerProps {
  selectedFile: File | null;
  onSelectFile: (file: File | null) => void;
  onValidationError: (message: string) => void;
  previewImageUrl: string | null;
  heatmapUrl: string | null;
  dicomMeta: DicomMetadata | null;
  isStreaming: boolean;
  isHistoryMode: boolean;
}

export function XrayCanvasViewer({
  selectedFile,
  onSelectFile,
  onValidationError,
  previewImageUrl,
  heatmapUrl,
  dicomMeta,
  isStreaming,
  isHistoryMode,
}: XrayCanvasViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [showHeatmap, setShowHeatmap] = useState(true);
  const [opacity, setOpacity] = useState(55);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [inverted, setInverted] = useState(false);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, origX: 0, origY: 0 });

  const [fileError, setFileError] = useState<string | null>(null);

  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const heatImgRef = useRef<HTMLImageElement | null>(null);

  const renderCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const baseImg = baseImgRef.current;
    if (!baseImg || !baseImg.complete || baseImg.naturalWidth === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    canvas.width = baseImg.naturalWidth || 512;
    canvas.height = baseImg.naturalHeight || 512;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Apply windowing filters (brightness/contrast/invert) ONLY to the base X-ray layer
    ctx.save();
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) invert(${inverted ? 100 : 0}%)`;
    ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    // Draw Grad-CAM / ViT Attention overlay unmodified by windowing filters
    const heatImg = heatImgRef.current;
    if (showHeatmap && heatImg && heatImg.complete && heatImg.naturalWidth > 0 && opacity > 0) {
      ctx.save();
      ctx.filter = "none";
      ctx.globalAlpha = opacity / 100;
      ctx.drawImage(heatImg, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  };

  useEffect(() => {
    if (!previewImageUrl) {
      baseImgRef.current = null;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const img = new Image();
    img.onload = () => {
      baseImgRef.current = img;
      renderCanvas();
    };
    img.src = previewImageUrl;
  }, [previewImageUrl]);

  useEffect(() => {
    if (!heatmapUrl) {
      heatImgRef.current = null;
      renderCanvas();
      return;
    }
    const img = new Image();
    img.onload = () => {
      heatImgRef.current = img;
      renderCanvas();
    };
    img.src = heatmapUrl;
  }, [heatmapUrl]);

  useEffect(() => {
    renderCanvas();
  }, [showHeatmap, opacity, brightness, contrast, inverted]);

  const validateAndSelect = (file: File | null) => {
    setFileError(null);
    if (!file) {
      onSelectFile(null);
      return;
    }

    const lower = file.name.toLowerCase();
    const matchedExt = ALLOWED_EXTENSIONS.find((ext) => lower.endsWith(ext));
    if (!matchedExt) {
      const msg =
        "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận DICOM (.dcm), PNG (.png) hoặc JPEG (.jpg, .jpeg).";
      setFileError(msg);
      onValidationError(msg);
      return;
    }

    const isDcm = matchedExt === ".dcm";
    const maxBytes = isDcm ? MAX_DICOM_BYTES : MAX_IMAGE_BYTES;
    if (file.size > maxBytes) {
      const limitLabel = isDcm ? "25 MB" : "15 MB";
      const msg = `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn tối đa ${limitLabel}.`;
      setFileError(msg);
      onValidationError(msg);
      return;
    }

    setZoom(1);
    setPan({ x: 0, y: 0 });
    setBrightness(100);
    setContrast(100);
    setInverted(false);
    onSelectFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndSelect(file);
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setBrightness(100);
    setContrast(100);
    setInverted(false);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoom <= 1 || !previewImageUrl) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    setPan({
      x: panStartRef.current.origX + (e.clientX - panStartRef.current.x),
      y: panStartRef.current.origY + (e.clientY - panStartRef.current.y),
    });
  };

  const handleMouseUp = () => setIsPanning(false);

  return (
    <section className="overflow-hidden rounded-[26px] border border-[#242B26] bg-[#111513] text-[#EEF1ED] shadow-[0_10px_30px_rgba(17,21,19,0.14)]">
      {/* Top PACS Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252C27] bg-[#181D1A] px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#242D27] text-[#B8D4B2]">
            <FileImage className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-xs font-semibold tracking-wide text-[#EEF1ED]">
            PACS X-Ray Viewer &amp; Grad-CAM
          </h2>
          {isHistoryMode && (
            <span className="rounded-full bg-[#DCE9D5]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#C5DEC0] ring-1 ring-[#B8D4B2]/30">
              Phiếu đã lưu
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#DCE9D5] px-3 py-1 text-[11px] font-semibold text-[#181C19] transition hover:bg-[#CFE1C6]"
        >
          <Upload className="h-3.5 w-3.5" />
          {selectedFile || previewImageUrl ? "Đổi phim" : "Tải phim"}
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".dcm,.png,.jpg,.jpeg,application/dicom,image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          validateAndSelect(f);
          e.target.value = "";
        }}
      />

      {fileError && (
        <div className="flex items-center gap-2 border-b border-[#4D2525] bg-[#2D1717] px-4 py-2 text-xs text-[#F4C4C4]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#E07A7A]" />
          <span>{fileError}</span>
        </div>
      )}

      {/* Main Dark Obsidian PACS Viewport */}
      {!previewImageUrl ? (
        <XrayDropzone
          selectedFile={selectedFile}
          isDraggingFile={isDraggingFile}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        />
      ) : (
        <div
          className={`relative h-[370px] overflow-hidden bg-[#0B0E0C] select-none sm:h-[420px] ${
            zoom > 1 ? (isPanning ? "cursor-grabbing" : "cursor-grab") : "cursor-default"
          }`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
        >
          {/* Corner PACS HUD (Top-Left) */}
          <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-col gap-0.5 rounded-xl bg-black/60 px-2.5 py-1.5 font-mono text-[10px] leading-snug text-[#C5DEC0] backdrop-blur-xs">
            <span>
              {dicomMeta?.is_dicom ? "DICOM" : "STD IMG"} • {dicomMeta?.modality || "CR/DX"} •{" "}
              {dicomMeta?.view_position || "N/A"}
            </span>
            {dicomMeta?.original_width && dicomMeta?.original_height && (
              <span className="text-[#CBD3CD]">
                {dicomMeta.original_width} × {dicomMeta.original_height} px
              </span>
            )}
          </div>

          {/* Corner PACS HUD (Top-Right) */}
          <div className="pointer-events-none absolute top-3 right-3 z-10 flex flex-col items-end gap-0.5 rounded-xl bg-black/60 px-2.5 py-1.5 font-mono text-[10px] leading-snug text-[#D8DFDA] backdrop-blur-xs">
            <span>ZOOM: {Math.round(zoom * 100)}%</span>
            <span>
              B:{brightness}% C:{contrast}%{inverted ? " INV" : ""}
            </span>
            {heatmapUrl && (
              <span className={showHeatmap ? "text-[#E6C78A]" : "text-[#7A847D]"}>
                CAM: {showHeatmap ? `${opacity}%` : "OFF"}
              </span>
            )}
          </div>

          {/* Canvas Container */}
          <div className="flex h-full w-full items-center justify-center">
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "center center",
              }}
              className="flex h-full w-full items-center justify-center transition-transform duration-75"
            >
              <canvas ref={canvasRef} className="max-h-full max-w-full object-contain" />
            </div>
          </div>

          {isDraggingFile && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#18241A]/80 text-sm font-semibold text-[#DCE9D5] backdrop-blur-xs">
              Thả tệp X-quang để thay thế phim hiện tại
            </div>
          )}

          {isStreaming && (
            <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center gap-2 bg-[#0E1310]/85 py-2.5 text-xs font-medium text-[#DCE9D5] backdrop-blur-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9AC194]" />
              Đang suy luận AI theo thời gian thực (SSE Streaming)...
            </div>
          )}
        </div>
      )}

      {/* PACS Controls Toolbar */}
      <PacsControlsToolbar
        hasImage={Boolean(previewImageUrl)}
        hasHeatmap={Boolean(heatmapUrl)}
        showHeatmap={showHeatmap}
        onShowHeatmapChange={setShowHeatmap}
        opacity={opacity}
        onOpacityChange={setOpacity}
        zoom={zoom}
        onZoomOut={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
        onZoomIn={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
        onResetView={handleResetView}
        brightness={brightness}
        onBrightnessChange={setBrightness}
        contrast={contrast}
        onContrastChange={setContrast}
        inverted={inverted}
        onToggleInvert={() => setInverted((v) => !v)}
      />

      {/* De-identified DICOM Metadata Strip */}
      {dicomMeta && <DicomMetadataStrip dicomMeta={dicomMeta} />}
    </section>
  );
}
