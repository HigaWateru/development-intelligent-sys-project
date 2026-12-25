import { Check, Copy, Plus, X } from "lucide-react";
import type { CatalogEntry } from "../../types";

interface PathologyCardProps {
  item: CatalogEntry;
  copiedKey: string | null;
  activeReportId: string | null;
  alreadyAdded: boolean;
  onCopy: (key: string, text: string) => void;
  onToggleIcd10OnReport?: (code: string) => void;
}

export function PathologyCard({
  item,
  copiedKey,
  activeReportId,
  alreadyAdded,
  onCopy,
  onToggleIcd10OnReport,
}: PathologyCardProps) {
  const hasCode = Boolean(item.icd10_code.trim());
  const codeKey = `code-${item.ai_label}-${item.icd10_code}`;
  const tplKey = `tpl-${item.ai_label}-${item.icd10_code}`;
  const templateText = `Mô tả: ${item.finding_template_vi}\nKết luận: ${item.impression_template_vi}`;

  return (
    <article className="flex flex-col justify-between gap-3 rounded-[20px] border border-[#E3E7DF] bg-[#F9FAF8] p-4 transition hover:border-[#C2D4BB] hover:bg-white">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {hasCode ? (
                <span className="rounded-full bg-[#181C19] px-2.5 py-0.5 font-mono text-xs font-bold text-[#DCE9D5]">
                  {item.icd10_code}
                </span>
              ) : (
                <span className="rounded-full border border-[#D4D9D0] bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#5D665F]">
                  Không gắn mã bệnh
                </span>
              )}
              <span className="rounded-full bg-[#E7EAE4] px-2 py-0.5 font-mono text-[10px] font-medium text-[#4C564F]">
                {item.ai_label}
              </span>
            </div>
            <h3 className="mt-2 text-sm font-bold text-[#181C19]">{item.label_vi}</h3>
            <p className="text-[11px] text-[#5D665F]">{item.icd10_name_vi}</p>
          </div>

          {hasCode && (
            <button
              type="button"
              onClick={() => onCopy(codeKey, item.icd10_code)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DDE2D9] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#3C453E] transition hover:bg-[#E5E8E2]"
              title="Sao chép mã ICD-10"
            >
              {copiedKey === codeKey ? (
                <>
                  <Check className="h-3 w-3 text-[#255C3F]" />
                  Đã chép
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Chép mã
                </>
              )}
            </button>
          )}
        </div>

        <div className="space-y-1.5 rounded-2xl border border-[#E7EAE4] bg-white p-3 text-xs leading-relaxed text-[#3C453E]">
          <p>
            <strong className="text-[#181C19]">Mẫu mô tả:</strong>{" "}
            {item.finding_template_vi || "—"}
          </p>
          <p>
            <strong className="text-[#181C19]">Mẫu kết luận:</strong>{" "}
            {item.impression_template_vi || "—"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onCopy(tplKey, templateText)}
          className="inline-flex items-center gap-1 rounded-full border border-[#DDE2D9] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#2A312C] transition hover:bg-[#F2F4F0]"
        >
          {copiedKey === tplKey ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#255C3F]" />
              Đã sao chép mẫu
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Sao chép mẫu
            </>
          )}
        </button>

        {hasCode && activeReportId && onToggleIcd10OnReport && (
          <button
            type="button"
            onClick={() => onToggleIcd10OnReport(item.icd10_code)}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
              alreadyAdded
                ? "bg-[#DCE9D5] text-[#1E3624] hover:bg-[#FBEAEA] hover:text-[#A12828]"
                : "bg-[#255C3F] text-white hover:bg-[#1E4B33]"
            }`}
            title={
              alreadyAdded
                ? `Bỏ mã ${item.icd10_code} khỏi phiếu ${activeReportId}`
                : `Thêm mã ${item.icd10_code} vào phiếu ${activeReportId}`
            }
          >
            {alreadyAdded ? (
              <>
                <X className="h-3.5 w-3.5" />
                Bỏ khỏi phiếu
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                Thêm vào phiếu
              </>
            )}
          </button>
        )}
      </div>
    </article>
  );
}
