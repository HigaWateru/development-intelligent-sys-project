import type { DiseasePrediction } from "../../types";

interface PredictionRowProps {
  pred: DiseasePrediction;
}

export function PredictionRow({ pred }: PredictionRowProps) {
  const pct = Math.min(100, Math.max(0, pred.probability * 100));
  const thrPct = Math.min(100, Math.max(0, pred.threshold * 100));
  const isAbnormal = pred.positive && pred.label !== "No Finding";

  return (
    <div
      className={`rounded-2xl border px-3.5 py-2.5 transition ${
        isAbnormal
          ? "border-[#F1CECE] bg-[#FDF5F5]"
          : pred.positive
            ? "border-[#C6DFCE] bg-[#F1F7F3]"
            : "border-[#E7EAE4] bg-[#F7F8F5]"
      }`}
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-[#181C19]">
            {pred.label_vi || pred.label}
          </span>
          <span className="text-[11px] text-[#737C75]">({pred.label})</span>
          {pred.icd10_code && (
            <span className="rounded-md bg-[#E7EAE4] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#2A312C]">
              {pred.icd10_code}
            </span>
          )}
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              isAbnormal
                ? "bg-[#181C19] text-white"
                : pred.positive
                  ? "bg-[#DCE9D5] text-[#1E3624]"
                  : "bg-white text-[#5D665F] ring-1 ring-[#DCE1D9]"
            }`}
          >
            {pred.positive ? "Dương tính" : "Âm tính"}
          </span>
        </div>

        <span
          className={`font-mono text-xs font-bold tabular-nums ${
            isAbnormal
              ? "text-[#A12828]"
              : pred.positive
                ? "text-[#1E5337]"
                : "text-[#3C453E]"
          }`}
        >
          {pct.toFixed(1)}%
          <span className="ml-1 font-sans text-[10px] font-normal text-[#7D867F]">
            (ngưỡng {thrPct.toFixed(0)}%)
          </span>
        </span>
      </div>

      <div className="relative h-2 overflow-hidden rounded-full bg-[#E3E7DF]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isAbnormal
              ? "bg-[#C94A4A]"
              : pred.positive
                ? "bg-[#2E704D]"
                : "bg-[#88A58D]"
          }`}
          style={{ width: `${pct}%` }}
        />
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-[#181C19]/80"
          style={{ left: `${thrPct}%` }}
          title={`Ngưỡng phân loại (threshold): ${thrPct.toFixed(0)}%`}
        />
      </div>
    </div>
  );
}
