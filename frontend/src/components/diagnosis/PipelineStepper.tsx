import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { PipelineProgress, PipelineStageState } from "../../types";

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

interface PipelineStepperProps {
  pipeline: PipelineProgress;
  totalLatencyMs: number | null;
}

export function PipelineStepper({ pipeline, totalLatencyMs }: PipelineStepperProps) {
  return (
    <div className="space-y-2 border-t border-[#EAEDE7] pt-3.5">
      <div className="flex items-center justify-between text-[11px] text-[#667068]">
        <span className="font-semibold">Tiến trình xử lý</span>
        {totalLatencyMs !== null && (
          <span className="rounded-full bg-[#DCE9D5] px-2.5 py-0.5 text-[10px] font-semibold text-[#1E3624] tabular-nums">
            Hoàn tất trong {(totalLatencyMs / 1000).toFixed(2)} giây
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <StageChip label="1. Đọc & chuẩn hóa phim" state={pipeline.stage0} />
        <StageChip label="2. Sàng lọc bệnh lý" state={pipeline.stage1} />
        <StageChip label="3. Soạn thảo gợi ý" state={pipeline.stage2} />
        <StageChip label="4. Hoàn thiện phiếu" state={pipeline.stage3} />
      </div>
    </div>
  );
}
