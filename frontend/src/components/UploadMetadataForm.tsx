import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Square,
  XCircle,
} from "lucide-react";
import type { MohServiceInfo, PipelineProgress, PipelineStageState } from "../types/api";

interface UploadMetadataFormProps {
  selectedFile: File | null;
  services: MohServiceInfo[];
  maLk: string;
  onMaLkChange: (val: string) => void;
  patientId: string;
  onPatientIdChange: (val: string) => void;
  maDichVu: string;
  onMaDichVuChange: (val: string) => void;
  includeHeatmap: boolean;
  onIncludeHeatmapChange: (val: boolean) => void;
  generateReport: boolean;
  onGenerateReportChange: (val: boolean) => void;
  useGuidedPrompt: boolean;
  onUseGuidedPromptChange: (val: boolean) => void;
  isStreaming: boolean;
  pipeline: PipelineProgress;
  totalLatencyMs: number | null;
  onRunDiagnosis: () => void;
  onCancelDiagnosis: () => void;
  onResetCase: () => void;
}

function StageChip({ label, state }: { label: string; state: PipelineStageState }) {
  const styles: Record<PipelineStageState, string> = {
    idle: "bg-[#F4F5F2] text-[#7D867F] ring-[#E5E8E2]",
    active: "bg-[#DCE9D5] text-[#1E3624] ring-[#B8D0AF] font-semibold",
    done: "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC] font-semibold",
    warn: "bg-[#FBF3E2] text-[#8C5811] ring-[#EBD3A4] font-semibold",
    error: "bg-[#FBEAEA] text-[#A12828] ring-[#F2C6C6] font-semibold",
  };

  return (
    <div
      className={`flex items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] ring-1 transition ${styles[state]}`}
    >
      {state === "active" && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
      {state === "done" && <CheckCircle2 className="h-3 w-3 shrink-0" />}
      {state === "warn" && <AlertTriangle className="h-3 w-3 shrink-0" />}
      {state === "error" && <XCircle className="h-3 w-3 shrink-0" />}
      <span className="truncate">{label}</span>
    </div>
  );
}

export function UploadMetadataForm({
  selectedFile,
  services,
  maLk,
  onMaLkChange,
  patientId,
  onPatientIdChange,
  maDichVu,
  onMaDichVuChange,
  includeHeatmap,
  onIncludeHeatmapChange,
  generateReport,
  onGenerateReportChange,
  useGuidedPrompt,
  onUseGuidedPromptChange,
  isStreaming,
  pipeline,
  totalLatencyMs,
  onRunDiagnosis,
  onCancelDiagnosis,
  onResetCase,
}: UploadMetadataFormProps) {
  return (
    <section className="space-y-4 rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F4F0] text-[#3E4C42]">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#181C19]">Chỉ định &amp; Tham số Phân tích</h2>
            <p className="text-[11px] text-[#6E7770]">Ánh xạ dữ liệu hành chính XML4 Bộ Y tế</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onResetCase}
          disabled={isStreaming}
          className="inline-flex items-center gap-1 rounded-full bg-[#F2F4F0] px-3 py-1.5 text-[11px] font-semibold text-[#4C564F] transition hover:bg-[#E5E8E2] hover:text-[#181C19] disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3" />
          Ca mới
        </button>
      </div>

      {/* Administrative Inputs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
            Mã lượt khám (<code className="font-mono text-[11px] text-[#2D6A4F]">MA_LK</code>)
          </label>
          <input
            type="text"
            value={maLk}
            onChange={(e) => onMaLkChange(e.target.value)}
            placeholder="Tự sinh nếu để trống"
            className="w-full rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2 text-sm text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
            Mã bệnh nhân (<code className="font-mono text-[11px] text-[#2D6A4F]">Patient ID</code>)
          </label>
          <input
            type="text"
            value={patientId}
            onChange={(e) => onPatientIdChange(e.target.value)}
            placeholder="Tự lấy từ DICOM nếu có"
            className="w-full rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2 text-sm text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
            Dịch vụ kỹ thuật Bộ Y tế (
            <code className="font-mono text-[11px] text-[#2D6A4F]">MA_DICH_VU</code>)
          </label>
          <select
            value={maDichVu}
            onChange={(e) => onMaDichVuChange(e.target.value)}
            className="w-full rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2 text-sm text-[#181C19] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          >
            {services.length === 0 ? (
              <option value={maDichVu}>{maDichVu} — Chụp X-quang ngực thẳng</option>
            ) : (
              services.map((svc) => (
                <option key={svc.ma_dich_vu} value={svc.ma_dich_vu}>
                  {svc.ma_dich_vu} — {svc.ten_chi_so} (LOINC {svc.loinc_code})
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Inference Options */}
      <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-2xl bg-[#F2F4F0] px-4 py-3 text-xs">
        <label className="flex cursor-pointer items-center gap-2 font-medium text-[#2A312C]">
          <input
            type="checkbox"
            checked={includeHeatmap}
            onChange={(e) => onIncludeHeatmapChange(e.target.checked)}
            className="h-4 w-4 rounded border-[#BFC7BC] accent-[#255C3F]"
          />
          Grad-CAM Heatmap
        </label>
        <label className="flex cursor-pointer items-center gap-2 font-medium text-[#2A312C]">
          <input
            type="checkbox"
            checked={generateReport}
            onChange={(e) => onGenerateReportChange(e.target.checked)}
            className="h-4 w-4 rounded border-[#BFC7BC] accent-[#255C3F]"
          />
          Sinh báo cáo
        </label>
        <label
          className={`flex items-center gap-2 font-medium ${
            generateReport ? "cursor-pointer text-[#2A312C]" : "cursor-not-allowed text-[#929B94]"
          }`}
        >
          <input
            type="checkbox"
            checked={useGuidedPrompt}
            disabled={!generateReport}
            onChange={(e) => onUseGuidedPromptChange(e.target.checked)}
            className="h-4 w-4 rounded border-[#BFC7BC] accent-[#255C3F] disabled:opacity-40"
          />
          Guided Prompting
        </label>
      </div>

      {/* Primary CTA */}
      <div className="flex gap-2">
        {!isStreaming ? (
          <button
            type="button"
            disabled={!selectedFile}
            onClick={onRunDiagnosis}
            className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#181C19] px-5 py-3 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(24,28,25,0.16)] transition hover:bg-[#2B322D] disabled:cursor-not-allowed disabled:bg-[#C6CCC3] disabled:text-[#5F6761] disabled:shadow-none"
          >
            <span>Phân tích X-Quang</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onCancelDiagnosis}
            className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#C23B3B] px-5 py-3 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(194,59,59,0.2)] transition hover:bg-[#A63131]"
          >
            <Square className="h-4 w-4" />
            <span>Hủy phân tích</span>
          </button>
        )}
      </div>

      {/* 4-Stage Pipeline Stepper */}
      <div className="space-y-2 border-t border-[#EAEDE7] pt-3.5">
        <div className="flex items-center justify-between text-[11px] text-[#667068]">
          <span className="font-semibold">Tiến trình Pipeline (SSE)</span>
          {totalLatencyMs !== null && (
            <span className="rounded-full bg-[#DCE9D5] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1E3624] tabular-nums">
              Tổng: {Math.round(totalLatencyMs)} ms
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <StageChip label="S0: DICOM" state={pipeline.stage0} />
          <StageChip label="S1: AI Vision" state={pipeline.stage1} />
          <StageChip label="S2: Báo cáo" state={pipeline.stage2} />
          <StageChip label="S3: Chuẩn BYT" state={pipeline.stage3} />
        </div>
      </div>
    </section>
  );
}
