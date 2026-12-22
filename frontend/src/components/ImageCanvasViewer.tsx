import { useEffect, useRef, useState } from "react";
import { Eye, Layers, Loader2, Play, Square, Upload } from "lucide-react";
import type { DicomMetadata, MohServiceInfo } from "../types/api";

interface ImageCanvasViewerProps {
  selectedFile: File | null;
  onSelectFile: (file: File | null) => void;
  previewImageUrl: string | null;
  heatmapUrl: string | null;
  dicomMeta: DicomMetadata | null;
  services: MohServiceInfo[];
  maLk: string;
  onMaLkChange: (val: string) => void;
  patientId: string;
  onPatientIdChange: (val: string) => void;
  maDichVu: string;
  onMaDichVuChange: (val: string) => void;
  isStreaming: boolean;
  onRunDiagnosis: () => void;
  onCancelDiagnosis: () => void;
}

export function ImageCanvasViewer({
  selectedFile,
  onSelectFile,
  previewImageUrl,
  heatmapUrl,
  dicomMeta,
  services,
  maLk,
  onMaLkChange,
  patientId,
  onPatientIdChange,
  maDichVu,
  onMaDichVuChange,
  isStreaming,
  onRunDiagnosis,
  onCancelDiagnosis,
}: ImageCanvasViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [opacity, setOpacity] = useState<number>(55);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Draw base X-ray image + Grad-CAM overlay on HTML5 <canvas>
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!previewImageUrl) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const baseImg = new Image();
    baseImg.onload = () => {
      canvas.width = baseImg.naturalWidth || 512;
      canvas.height = baseImg.naturalHeight || 512;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height);

      if (showHeatmap && heatmapUrl && opacity > 0) {
        const heatImg = new Image();
        heatImg.onload = () => {
          ctx.save();
          ctx.globalAlpha = opacity / 100;
          ctx.drawImage(heatImg, 0, 0, canvas.width, canvas.height);
          ctx.restore();
        };
        heatImg.src = heatmapUrl;
      }
    };
    baseImg.src = previewImageUrl;
  }, [previewImageUrl, heatmapUrl, opacity, showHeatmap]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onSelectFile(file);
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Eye className="h-4 w-4 text-teal-600" />
          Ảnh X-Quang &amp; Lớp phủ Grad-CAM
        </h2>
        {selectedFile && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-xs font-medium text-teal-700 hover:underline"
          >
            Đổi file ảnh
          </button>
        )}
      </div>

      {/* Upload / Canvas area */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".dcm,.png,.jpg,.jpeg,application/dicom,image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          onSelectFile(f);
        }}
      />

      {!previewImageUrl ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`flex h-80 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
            isDragging
              ? "border-teal-500 bg-teal-50"
              : "border-slate-300 bg-slate-50 hover:border-teal-400 hover:bg-teal-50/40"
          }`}
        >
          <Upload className="mb-3 h-10 w-10 text-teal-600" />
          <p className="text-sm font-medium text-slate-800">
            Kéo thả hoặc bấm để chọn ảnh X-quang
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Hỗ trợ chuẩn <strong>DICOM (.dcm, ≤ 25 MB)</strong>, PNG, JPG/JPEG (≤ 15 MB)
          </p>
          {selectedFile && (
            <div className="mt-3 rounded-lg bg-teal-100 px-3 py-1.5 text-xs font-medium text-teal-800">
              Đã chọn: {selectedFile.name} (bấm &ldquo;Chạy chẩn đoán&rdquo; để giải mã DICOM)
            </div>
          )}
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-slate-950">
          <canvas
            ref={canvasRef}
            className="mx-auto block max-h-[420px] w-full object-contain"
          />
          {isStreaming && (
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-slate-900/75 py-2 text-xs text-white backdrop-blur-sm">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Đang suy luận AI...
            </div>
          )}
        </div>
      )}

      {/* Grad-CAM Overlay Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={showHeatmap}
            onChange={(e) => setShowHeatmap(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
          />
          <Layers className="h-3.5 w-3.5 text-slate-500" />
          Hiện bản đồ nhiệt Grad-CAM
        </label>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Độ mờ</span>
          <input
            type="range"
            min={0}
            max={100}
            value={opacity}
            disabled={!showHeatmap || !heatmapUrl}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="h-1.5 w-28 cursor-pointer accent-teal-600 disabled:opacity-40"
          />
          <span className="w-9 text-right text-xs font-medium text-slate-700">{opacity}%</span>
        </div>
      </div>

      {/* DICOM Metadata Strip */}
      {dicomMeta && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-3">
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-400">
              Định dạng
            </span>
            <span className="font-medium text-slate-800">
              {dicomMeta.is_dicom ? "DICOM (.dcm)" : "PNG / JPEG"}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-400">
              Modality / Góc
            </span>
            <span className="font-medium text-slate-800">
              {dicomMeta.modality || "—"} / {dicomMeta.view_position || "—"}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-400">
              Photometric
            </span>
            <span className="font-medium text-slate-800">
              {dicomMeta.photometric_interpretation || "RGB"}
            </span>
          </div>
        </div>
      )}

      {/* Administrative Inputs for MOH XML4 / FHIR */}
      <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Mã lượt khám (MA_LK)
          </label>
          <input
            type="text"
            value={maLk}
            onChange={(e) => onMaLkChange(e.target.value)}
            placeholder="Tự sinh nếu để trống"
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Mã bệnh nhân (Patient ID)
          </label>
          <input
            type="text"
            value={patientId}
            onChange={(e) => onPatientIdChange(e.target.value)}
            placeholder="Tự lấy từ DICOM nếu có"
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Dịch vụ kỹ thuật Bộ Y tế (MA_DICH_VU)
          </label>
          <select
            value={maDichVu}
            onChange={(e) => onMaDichVuChange(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
          >
            {services.map((svc) => (
              <option key={svc.ma_dich_vu} value={svc.ma_dich_vu}>
                {svc.ma_dich_vu} — {svc.ten_chi_so} (LOINC {svc.loinc_code})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex gap-2">
        {!isStreaming ? (
          <button
            type="button"
            disabled={!selectedFile}
            onClick={onRunDiagnosis}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Play className="h-4 w-4" />
            Chạy chẩn đoán AI (SSE Streaming)
          </button>
        ) : (
          <button
            type="button"
            onClick={onCancelDiagnosis}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700"
          >
            <Square className="h-4 w-4" />
            Hủy chẩn đoán
          </button>
        )}
      </div>
    </section>
  );
}
