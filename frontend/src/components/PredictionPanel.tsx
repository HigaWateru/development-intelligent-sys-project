import { useMemo, useState } from "react";
import { AlertCircle, BarChart3, CheckCircle2, Filter } from "lucide-react";
import type { DiseasePrediction } from "../types/api";

interface PredictionPanelProps {
  predictions: DiseasePrediction[];
  stage1LatencyMs: number | null;
}

export function PredictionPanel({ predictions, stage1LatencyMs }: PredictionPanelProps) {
  const [onlyAbnormal, setOnlyAbnormal] = useState(false);

  const sortedPredictions = useMemo(() => {
    return [...predictions].sort((a, b) => {
      const aAbnormal = a.positive && a.label !== "No Finding";
      const bAbnormal = b.positive && b.label !== "No Finding";
      if (aAbnormal !== bAbnormal) return aAbnormal ? -1 : 1;
      if (a.positive !== b.positive) return a.positive ? -1 : 1;
      return b.probability - a.probability;
    });
  }, [predictions]);

  const abnormalCount = useMemo(
    () => predictions.filter((p) => p.positive && p.label !== "No Finding").length,
    [predictions]
  );

  const topPrediction = useMemo(() => {
    if (sortedPredictions.length === 0) return null;
    return sortedPredictions.reduce((best, cur) =>
      cur.probability > best.probability ? cur : best
    );
  }, [sortedPredictions]);

  const visiblePredictions = useMemo(() => {
    if (!onlyAbnormal) return sortedPredictions;
    return sortedPredictions.filter((p) => p.positive && p.label !== "No Finding");
  }, [sortedPredictions, onlyAbnormal]);

  return (
    <section className="rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
      {/* Header */}
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#DCE9D5] text-[#1E3624]">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#181C19]">
              Dự đoán 14 Bệnh lý &amp; Ánh xạ ICD-10
            </h2>
            <p className="text-[11px] text-[#6E7770]">
              Tổng hợp xác suất phân loại AI so với ngưỡng lâm sàng
            </p>
          </div>
        </div>

        {predictions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ${
                abnormalCount > 0
                  ? "bg-[#FBEAEA] text-[#A12828] ring-[#F2C6C6]"
                  : "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC]"
              }`}
            >
              {abnormalCount > 0 ? (
                <>
                  <AlertCircle className="h-3.5 w-3.5" />
                  {abnormalCount} dấu hiệu dương tính
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Chưa ghi nhận bất thường
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => setOnlyAbnormal((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                onlyAbnormal
                  ? "bg-[#181C19] text-white"
                  : "bg-[#F2F4F0] text-[#3C453E] ring-1 ring-[#DDE2D9] hover:bg-[#E5E8E2]"
              }`}
            >
              <Filter className="h-3 w-3" />
              {onlyAbnormal ? "Chỉ hiện bất thường" : "Tất cả 14 nhãn"}
            </button>
          </div>
        )}
      </div>

      {/* Compact Clinical KPI Strip */}
      {predictions.length > 0 && (
        <div className="mb-4 grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-[#E7EAE4] bg-[#F6F7F4] px-3.5 py-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737C75]">
              Vượt ngưỡng
            </span>
            <p className="mt-0.5 text-xl font-bold tracking-tight text-[#181C19] tabular-nums">
              {abnormalCount}
              <span className="ml-1 text-xs font-medium text-[#7D867F]">/ {predictions.length}</span>
            </p>
          </div>
          <div className="rounded-2xl border border-[#E7EAE4] bg-[#F6F7F4] px-3.5 py-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737C75]">
              Cao nhất
            </span>
            <p className="mt-0.5 text-xl font-bold tracking-tight text-[#181C19] tabular-nums">
              {topPrediction ? `${(topPrediction.probability * 100).toFixed(1)}%` : "—"}
            </p>
            {topPrediction && (
              <p className="truncate text-[10px] font-medium text-[#5E6860]">
                {topPrediction.label_vi || topPrediction.label}
              </p>
            )}
          </div>
          <div className="rounded-2xl border border-[#D4E3CC] bg-gradient-to-br from-[#E2EEDC] to-[#D4E4CC] px-3.5 py-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#33503A]">
              Stage 1 Latency
            </span>
            <p className="mt-0.5 font-mono text-xl font-bold tracking-tight text-[#18211A] tabular-nums">
              {stage1LatencyMs !== null ? `${stage1LatencyMs.toFixed(0)}` : "—"}
              <span className="ml-1 font-sans text-xs font-medium text-[#3C5842]">ms</span>
            </p>
          </div>
        </div>
      )}

      {/* Prediction Rows */}
      {predictions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D6DDD2] bg-[#F6F7F4] py-10 text-center text-xs text-[#667068]">
          Tải phim X-quang và bấm <strong className="text-[#181C19]">&ldquo;Phân tích X-Quang&rdquo;</strong>{" "}
          để xem xác suất 14 bệnh lý kèm mã ICD-10 (Stage 1 trả về &lt; 0.5s, không phải chờ VLM).
        </div>
      ) : visiblePredictions.length === 0 ? (
        <div className="rounded-2xl border border-[#C2DFCC] bg-[#E3F0E7]/60 py-6 text-center text-xs font-medium text-[#1E5337]">
          Không có nhãn bất thường nào vượt ngưỡng threshold. Bấm &ldquo;Chỉ hiện bất thường&rdquo;
          để xem lại đầy đủ 14 nhãn.
        </div>
      ) : (
        <div className="clinical-scroll max-h-[268px] space-y-2 overflow-y-auto pr-1">
          {visiblePredictions.map((pred) => {
            const pct = Math.min(100, Math.max(0, pred.probability * 100));
            const thrPct = Math.min(100, Math.max(0, pred.threshold * 100));
            const isAbnormal = pred.positive && pred.label !== "No Finding";

            return (
              <div
                key={pred.label}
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
          })}
        </div>
      )}
    </section>
  );
}
