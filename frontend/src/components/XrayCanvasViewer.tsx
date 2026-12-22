import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Contrast,
  Copy,
  FileImage,
  Layers,
  Loader2,
  RotateCcw,
  SunMedium,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { DicomMetadata } from "../types/api";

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

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
  const [copiedUid, setCopiedUid] = useState(false);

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

  const handleCopyUid = (uid: string) => {
    void navigator.clipboard.writeText(uid);
    setCopiedUid(true);
    window.setTimeout(() => setCopiedUid(false), 1800);
  };

  const isSelectedDcm = selectedFile?.name.toLowerCase().endsWith(".dcm") ?? false;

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
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`m-3 flex h-[350px] cursor-pointer flex-col items-center justify-center rounded-[20px] border-2 border-dashed p-6 text-center transition ${
            isDraggingFile
              ? "border-[#A3C49B] bg-[#1E2A20]"
              : "border-[#303933] bg-[#151A17] hover:border-[#6F8F6A] hover:bg-[#19201B]"
          }`}
        >
          {isSelectedDcm && selectedFile ? (
            <div className="max-w-sm space-y-2.5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#243227] text-[#C5DEC0] ring-1 ring-[#4F6A52]">
                <FileImage className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-[#DCE9D5]">
                Đã nạp tệp DICOM: {selectedFile.name}
              </p>
              <p className="text-xs text-[#9AA59D]">
                Dung lượng: {formatFileSize(selectedFile.size)}
              </p>
              <p className="rounded-2xl bg-[#1E2520] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#C7D0C9] ring-1 ring-[#303B33]">
                Trình duyệt không hiển thị trực tiếp định dạng <code>.dcm</code>. Hãy bấm{" "}
                <strong className="text-[#DCE9D5]">&ldquo;Phân tích X-Quang&rdquo;</strong> bên dưới
                để Backend xử lý chuẩn hóa <code>MONOCHROME1→2</code> + Windowing và trả ảnh xem
                trước.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1F2721] text-[#B8D4B2] ring-1 ring-[#354238]">
                <Upload className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-[#EEF1ED]">
                Kéo thả hoặc nhấn để chọn phim X-quang phổi
              </p>
              <p className="mt-1.5 text-xs text-[#9AA59D]">
                Hỗ trợ chuẩn <strong className="text-[#DCE9D5]">DICOM (.dcm, ≤ 25 MB)</strong>,{" "}
                <strong className="text-[#DCE9D5]">PNG / JPG / JPEG (≤ 15 MB)</strong>
              </p>
              <p className="mt-3 text-[11px] text-[#6E7A72]">
                Ảnh bệnh nhân không lưu vào localStorage / IndexedDB trình duyệt.
              </p>
            </>
          )}
        </div>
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
      <div className="space-y-2.5 border-t border-[#252C27] bg-[#181D1A] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[#E5EAE6]">
              <input
                type="checkbox"
                checked={showHeatmap}
                onChange={(e) => setShowHeatmap(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#4A564D] bg-[#222924] accent-[#8BB888]"
              />
              <Layers className="h-3.5 w-3.5 text-[#B8D4B2]" />
              Grad-CAM
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#9AA59D]">Opacity</span>
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                disabled={!showHeatmap || !heatmapUrl}
                onChange={(e) => setOpacity(Number(e.target.value))}
                aria-label="Độ mờ Grad-CAM"
                className="h-1.5 w-24 cursor-pointer accent-[#9BC095] disabled:opacity-35"
              />
              <span className="w-8 text-right font-mono text-[11px] text-[#D8DFDA] tabular-nums">
                {opacity}%
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!previewImageUrl}
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              title="Thu nhỏ"
              className="rounded-full bg-[#242B26] p-1.5 text-[#CBD3CD] transition hover:bg-[#313B34] hover:text-white disabled:opacity-35"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-[11px] text-[#D8DFDA] tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              disabled={!previewImageUrl}
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              title="Phóng to"
              className="rounded-full bg-[#242B26] p-1.5 text-[#CBD3CD] transition hover:bg-[#313B34] hover:text-white disabled:opacity-35"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!previewImageUrl}
              onClick={handleResetView}
              title="Đặt lại góc nhìn & độ sáng/tương phản"
              className="ml-1 inline-flex items-center gap-1 rounded-full bg-[#242B26] px-2.5 py-1 text-[11px] font-medium text-[#CBD3CD] transition hover:bg-[#313B34] hover:text-white disabled:opacity-35"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#262E28] pt-2.5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5">
              <SunMedium className="h-3.5 w-3.5 text-[#9AA59D]" />
              <span className="text-[11px] text-[#9AA59D]">Sáng</span>
              <input
                type="range"
                min={50}
                max={150}
                value={brightness}
                disabled={!previewImageUrl}
                onChange={(e) => setBrightness(Number(e.target.value))}
                aria-label="Độ sáng"
                className="h-1.5 w-20 cursor-pointer accent-[#C5DEC0] disabled:opacity-35"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Contrast className="h-3.5 w-3.5 text-[#9AA59D]" />
              <span className="text-[11px] text-[#9AA59D]">Tương phản</span>
              <input
                type="range"
                min={50}
                max={200}
                value={contrast}
                disabled={!previewImageUrl}
                onChange={(e) => setContrast(Number(e.target.value))}
                aria-label="Độ tương phản"
                className="h-1.5 w-20 cursor-pointer accent-[#C5DEC0] disabled:opacity-35"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={!previewImageUrl}
            onClick={() => setInverted((v) => !v)}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-35 ${
              inverted
                ? "bg-[#DCE9D5] text-[#181C19]"
                : "bg-[#242B26] text-[#CBD3CD] ring-1 ring-[#353F38] hover:bg-[#313B34]"
            }`}
          >
            {inverted ? "Đã đảo màu (Invert)" : "Đảo ngược màu"}
          </button>
        </div>
      </div>

      {/* De-identified DICOM Metadata Strip */}
      {dicomMeta && (
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#252C27] bg-[#141916] px-4 py-3 text-[11px] sm:grid-cols-3">
          <div>
            <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
              Modality / ViewPosition
            </span>
            <span className="font-medium text-[#E5EAE6]">
              {dicomMeta.modality || "—"} / {dicomMeta.view_position || "—"}
            </span>
          </div>
          <div>
            <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
              Photometric
            </span>
            <span className="font-mono text-[10px] font-medium text-[#C5DEC0]">
              {dicomMeta.photometric_interpretation || "RGB (8-bit)"}
            </span>
          </div>
          <div>
            <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
              StudyDate
            </span>
            <span className="font-mono text-[10px] font-medium text-[#E5EAE6]">
              {dicomMeta.study_date || "—"}
            </span>
          </div>
          <div>
            <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
              Kích thước gốc
            </span>
            <span className="font-mono text-[10px] font-medium text-[#E5EAE6]">
              {dicomMeta.original_width && dicomMeta.original_height
                ? `${dicomMeta.original_width} × ${dicomMeta.original_height} px`
                : "—"}
            </span>
          </div>
          <div className="col-span-2">
            <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
              StudyInstanceUID (Ẩn danh PHI)
            </span>
            {dicomMeta.study_instance_uid ? (
              <div className="flex items-center gap-1.5">
                <span
                  className="truncate font-mono text-[10px] text-[#CBD3CD]"
                  title={dicomMeta.study_instance_uid}
                >
                  {dicomMeta.study_instance_uid}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyUid(dicomMeta.study_instance_uid!)}
                  className="shrink-0 rounded-full p-1 text-[#8D9890] hover:bg-[#242B26] hover:text-[#DCE9D5]"
                  title="Sao chép StudyInstanceUID"
                >
                  {copiedUid ? (
                    <Check className="h-3 w-3 text-[#9BC095]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            ) : (
              <span className="text-[#6E7A72]">—</span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
