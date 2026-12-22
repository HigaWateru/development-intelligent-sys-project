import { AlertCircle, BarChart3, CheckCircle2 } from "lucide-react";
import type { DiseasePrediction } from "../types/api";

interface PredictionPanelProps {
  predictions: DiseasePrediction[];
  stage1LatencyMs: number | null;
}

export function PredictionPanel({ predictions, stage1LatencyMs }: PredictionPanelProps) {
  const positivesCount = predictions.filter((p) => p.positive && p.label !== "No Finding").length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <BarChart3 className="h-4 w-4 text-teal-600" />
          Phân loại bệnh lý &amp; Ánh xạ ICD-10 Bộ Y tế
        </h2>
        <div className="flex items-center gap-2 text-xs">
          {stage1LatencyMs !== null && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
              Stage 1: {stage1LatencyMs.toFixed(1)} ms
            </span>
          )}
          {predictions.length > 0 && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
                positivesCount > 0
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              }`}
            >
              {positivesCount > 0 ? (
                <>
                  <AlertCircle className="h-3.5 w-3.5" />
                  {positivesCount} dấu hiệu vượt ngưỡng
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Chưa ghi nhận bất thường
                </>
              )}
            </span>
          )}
        </div>
      </div>

      {predictions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
          Tải ảnh X-quang và chạy chẩn đoán để xem xác suất 14 bệnh lý kèm mã ICD-10.
        </div>
      ) : (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {predictions.map((pred) => {
            const pct = Math.round(pred.probability * 100);
            const thrPct = Math.round(pred.threshold * 100);
            const isAlert = pred.positive && pred.label !== "No Finding";

            return (
              <div
                key={pred.label}
                className={`rounded-lg border px-3 py-2 transition ${
                  isAlert
                    ? "border-rose-200 bg-rose-50/60"
                    : "border-slate-100 bg-slate-50/50"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">
                      {pred.label_vi || pred.label}
                    </span>
                    <span className="text-slate-400">({pred.label})</span>
                    {pred.icd10_code && (
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        {pred.icd10_code}
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-semibold tabular-nums ${
                      isAlert ? "text-rose-700" : "text-slate-600"
                    }`}
                  >
                    {pct}%
                    <span className="ml-1 font-normal text-slate-400">(ngưỡng {thrPct}%)</span>
                  </span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isAlert ? "bg-rose-500" : pred.positive ? "bg-emerald-500" : "bg-teal-500/70"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-700/70"
                    style={{ left: `${thrPct}%` }}
                    title={`Threshold: ${thrPct}%`}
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
