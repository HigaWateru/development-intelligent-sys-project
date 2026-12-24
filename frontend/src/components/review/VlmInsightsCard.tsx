import { useState } from "react";
import { Languages, Sparkles } from "lucide-react";
import { formatReportMultiline } from "../../lib/formatters";

interface VlmInsightsCardProps {
  isVlmStreaming: boolean;
  findingsEn: string;
  impressionEn: string;
  findingsVi: string;
  impressionVi: string;
}

export function VlmInsightsCard({
  isVlmStreaming,
  findingsEn,
  impressionEn,
  findingsVi,
  impressionVi,
}: VlmInsightsCardProps) {
  const [showOriginalEn, setShowOriginalEn] = useState(false);

  const hasContent = Boolean(
    isVlmStreaming || findingsVi || impressionVi || findingsEn || impressionEn
  );
  if (!hasContent) return null;

  const displayFindings = formatReportMultiline(findingsVi || findingsEn);
  const displayImpression = formatReportMultiline(impressionVi || impressionEn);
  const displayFindingsEn = formatReportMultiline(findingsEn);
  const displayImpressionEn = formatReportMultiline(impressionEn);

  return (
    <div className="rounded-[20px] bg-gradient-to-br from-[#E2EEDC] via-[#D8E7D0] to-[#CBE0C1] p-4 text-xs text-[#18211A] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] ring-1 ring-[#C0D6B6]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 font-bold text-[#1A2E1F]">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/80 text-[#255C3F] shadow-xs">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          Gợi ý tham khảo từ AI (Tiếng Việt)
        </p>
        <div className="flex items-center gap-2">
          {!isVlmStreaming && (findingsEn || impressionEn) && (
            <button
              type="button"
              onClick={() => setShowOriginalEn((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full bg-white/75 px-2.5 py-0.5 text-[10px] font-semibold text-[#23402A] transition hover:bg-white"
            >
              <Languages className="h-3 w-3" />
              {showOriginalEn ? "Ẩn bản gốc (EN)" : "Xem bản gốc (EN)"}
            </button>
          )}
          {isVlmStreaming && (
            <span className="rounded-full bg-white/70 px-2.5 py-0.5 text-[10px] font-semibold text-[#23402A]">
              Đang phân tích &amp; tổng hợp...
            </span>
          )}
        </div>
      </div>

      <div className="space-y-1.5 rounded-2xl bg-white/60 p-3 leading-relaxed text-[#223026] backdrop-blur-xs">
        {isVlmStreaming ? (
          <p className="text-[#3C5042]">
            Đang đọc hình ảnh X-quang và chuyển ngữ kết quả sang tiếng Việt...
            <span className="animate-stream-cursor" />
          </p>
        ) : (
          <>
            {displayFindings && (
              <div>
                <p className="font-semibold text-[#142017]">Mô tả (AI):</p>
                <p className="mt-0.5 whitespace-pre-line">{displayFindings}</p>
              </div>
            )}
            {displayImpression && (
              <div>
                <p className="font-semibold text-[#142017]">Kết luận (AI):</p>
                <p className="mt-0.5 whitespace-pre-line">{displayImpression}</p>
              </div>
            )}
            {showOriginalEn && (displayFindingsEn || displayImpressionEn) && (
              <div className="mt-2 space-y-1.5 border-t border-[#C0D6B6]/70 pt-2 text-[11px] text-[#45564A]">
                {displayFindingsEn && (
                  <div>
                    <p className="font-semibold">Findings (EN):</p>
                    <p className="whitespace-pre-line">{displayFindingsEn}</p>
                  </div>
                )}
                {displayImpressionEn && (
                  <div>
                    <p className="font-semibold">Impression (EN):</p>
                    <p className="whitespace-pre-line">{displayImpressionEn}</p>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
