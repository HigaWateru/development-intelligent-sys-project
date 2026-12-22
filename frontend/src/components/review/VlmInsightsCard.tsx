import { Sparkles } from "lucide-react";

interface VlmInsightsCardProps {
  isVlmStreaming: boolean;
  reportTtftMs: number | null;
  reportLatencyMs: number | null;
  findingsEn: string;
  impressionEn: string;
}

export function VlmInsightsCard({
  isVlmStreaming,
  reportTtftMs,
  reportLatencyMs,
  findingsEn,
  impressionEn,
}: VlmInsightsCardProps) {
  if (!isVlmStreaming && !findingsEn && !impressionEn) return null;

  return (
    <div className="rounded-[20px] bg-gradient-to-br from-[#E2EEDC] via-[#D8E7D0] to-[#CBE0C1] p-4 text-xs text-[#18211A] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] ring-1 ring-[#C0D6B6]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 font-bold text-[#1A2E1F]">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/80 text-[#255C3F] shadow-xs">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          AI Insights — Báo cáo tiếng Anh (VLM Stream)
        </p>
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#23402A]">
          {reportTtftMs !== null && (
            <span className="rounded-full bg-white/70 px-2 py-0.5">
              TTFT: {Math.round(reportTtftMs)} ms
            </span>
          )}
          {reportLatencyMs !== null && reportLatencyMs > 0 && (
            <span className="rounded-full bg-white/70 px-2 py-0.5">
              Latency: {Math.round(reportLatencyMs)} ms
            </span>
          )}
        </div>
      </div>
      <div className="space-y-1.5 rounded-2xl bg-white/60 p-3 leading-relaxed text-[#223026] backdrop-blur-xs">
        {(findingsEn || isVlmStreaming) && (
          <p>
            <strong className="text-[#142017]">Findings:</strong> {findingsEn}
            {isVlmStreaming && !impressionEn && <span className="animate-stream-cursor" />}
          </p>
        )}
        {impressionEn && (
          <p>
            <strong className="text-[#142017]">Impression:</strong> {impressionEn}
            {isVlmStreaming && <span className="animate-stream-cursor" />}
          </p>
        )}
      </div>
    </div>
  );
}
