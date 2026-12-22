import { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  FileText,
  Plus,
  Search,
  Stethoscope,
  X,
} from "lucide-react";
import type { MohCatalogResponse } from "../types/api";

interface Icd10CatalogPageProps {
  catalogResponse: MohCatalogResponse | null;
  activeReportId: string | null;
  selectedIcd10: string[];
  onToggleIcd10OnReport?: (code: string) => void;
}

const CHAPTER_FILTERS = [
  { id: "ALL", label: "Tất cả" },
  { id: "J", label: "Hô hấp (J)" },
  { id: "I", label: "Tim mạch (I)" },
  { id: "R", label: "Dấu hiệu CĐHA (R)" },
  { id: "S", label: "Chấn thương (S)" },
  { id: "Z", label: "Khác (Z)" },
] as const;

export function Icd10CatalogPage({
  catalogResponse,
  activeReportId,
  selectedIcd10,
  onToggleIcd10OnReport,
}: Icd10CatalogPageProps) {
  const [query, setQuery] = useState("");
  const [chapter, setChapter] = useState<string>("ALL");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const pathologies = catalogResponse?.pathologies ?? [];
  const services = catalogResponse?.services ?? [];

  const uniqueCodeCount = useMemo(
    () => new Set(pathologies.map((p) => p.icd10_code)).size,
    [pathologies]
  );

  const filteredPathologies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pathologies.filter((item) => {
      if (chapter !== "ALL" && !item.icd10_code.toUpperCase().startsWith(chapter)) {
        return false;
      }
      if (!q) return true;
      return (
        item.icd10_code.toLowerCase().includes(q) ||
        item.label_vi.toLowerCase().includes(q) ||
        item.icd10_name_vi.toLowerCase().includes(q) ||
        item.ai_label.toLowerCase().includes(q) ||
        item.finding_template_vi.toLowerCase().includes(q) ||
        item.impression_template_vi.toLowerCase().includes(q)
      );
    });
  }, [pathologies, query, chapter]);

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <div className="space-y-4">
      {/* 3-Card Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[22px] border border-[#E1E5DD] bg-white p-4 shadow-[0_2px_12px_rgba(20,28,22,0.03)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7770]">
              Nhóm bệnh lý X-Quang
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F4F0] text-[#3E4C42]">
              <Stethoscope className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#181C19] tabular-nums">
            {pathologies.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#737C75]">Nhãn bệnh lý chuẩn CheXpert</p>
        </div>

        <div className="rounded-[22px] border border-[#D4E3CC] bg-gradient-to-br from-[#E2EEDC] to-[#D4E4CC] p-4 shadow-[0_2px_12px_rgba(20,28,22,0.03)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#33503A]">
              Mã ICD-10 danh mục
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/75 text-[#255C3F]">
              <BookOpen className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#18211A] tabular-nums">
            {uniqueCodeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#3C5842]">Ánh xạ theo chuẩn Bộ Y tế</p>
        </div>

        <div className="rounded-[22px] border border-[#E1E5DD] bg-white p-4 shadow-[0_2px_12px_rgba(20,28,22,0.03)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7770]">
              Dịch vụ kỹ thuật CĐHA
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F4F0] text-[#3E4C42]">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#181C19] tabular-nums">
            {services.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#737C75]">Chuẩn XML4 QĐ 130 &amp; LOINC</p>
        </div>
      </div>

      {/* Main Pathology & ICD-10 Lookup Bento Card */}
      <section className="space-y-4 rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#181C19]">
              Bảng tra cứu Mã bệnh ICD-10 &amp; Mẫu mô tả tiếng Việt
            </h2>
            <p className="text-xs text-[#667068]">
              Hỗ trợ bác sĩ đối chiếu mã bệnh, sao chép mẫu mô tả/kết luận chuẩn Bộ Y tế
              {activeReportId ? ` hoặc thêm trực tiếp vào phiếu ${activeReportId}.` : "."}
            </p>
          </div>
          <span className="self-start rounded-full bg-[#F2F4F0] px-3 py-1 text-[11px] font-semibold text-[#3C453E] ring-1 ring-[#DDE2D9] md:self-auto">
            {filteredPathologies.length} / {pathologies.length} kết quả
          </span>
        </div>

        {/* Search & Chapter Filter Bar */}
        <div className="space-y-3 rounded-[20px] border border-[#E3E7DF] bg-[#F6F7F4] p-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7D867F]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo mã ICD-10 (VD: J18, I51.7, J90), tên bệnh lý tiếng Việt, tiếng Anh hoặc từ khóa mô tả..."
              className="w-full rounded-full border border-[#DDE2D9] bg-white py-2.5 pr-10 pl-10 text-xs text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#7D867F] hover:bg-[#F2F4F0] hover:text-[#181C19]"
                aria-label="Xóa từ khóa"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CHAPTER_FILTERS.map((f) => {
              const active = chapter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setChapter(f.id)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "bg-[#181C19] text-white"
                      : "bg-white text-[#4C564F] ring-1 ring-[#DDE2D9] hover:bg-[#E7EDE4] hover:text-[#181C19]"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Lookup Cards Grid */}
        {!catalogResponse ? (
          <div className="rounded-2xl border border-dashed border-[#D6DDD2] bg-[#F6F7F4] py-12 text-center text-xs text-[#667068]">
            Đang tải danh mục ICD-10 từ máy chủ...
          </div>
        ) : filteredPathologies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D6DDD2] bg-[#F6F7F4] py-10 text-center text-xs text-[#667068]">
            Không tìm thấy mã bệnh nào khớp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {filteredPathologies.map((item) => {
              const codeKey = `code-${item.ai_label}-${item.icd10_code}`;
              const tplKey = `tpl-${item.ai_label}-${item.icd10_code}`;
              const alreadyAdded = selectedIcd10.includes(item.icd10_code);
              const templateText = `Mô tả: ${item.finding_template_vi}\nKết luận: ${item.impression_template_vi}`;

              return (
                <article
                  key={`${item.ai_label}-${item.icd10_code}`}
                  className="flex flex-col justify-between gap-3 rounded-[20px] border border-[#E3E7DF] bg-[#F9FAF8] p-4 transition hover:border-[#C2D4BB] hover:bg-white"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#181C19] px-2.5 py-0.5 font-mono text-xs font-bold text-[#DCE9D5]">
                            {item.icd10_code}
                          </span>
                          <span className="rounded-full bg-[#E7EAE4] px-2 py-0.5 font-mono text-[10px] font-medium text-[#4C564F]">
                            {item.ai_label}
                          </span>
                        </div>
                        <h3 className="mt-2 text-sm font-bold text-[#181C19]">{item.label_vi}</h3>
                        <p className="text-[11px] text-[#5D665F]">{item.icd10_name_vi}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCopy(codeKey, item.icd10_code)}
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
                      onClick={() => handleCopy(tplKey, templateText)}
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

                    {activeReportId && onToggleIcd10OnReport && (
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
            })}
          </div>
        )}
      </section>

      {/* MOH Technical Services Table */}
      <section className="space-y-3 rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
        <div>
          <h2 className="text-sm font-bold text-[#181C19]">
            Danh mục Dịch vụ Kỹ thuật CĐHA (XML4 QĐ 130/QĐ-BYT &amp; LOINC)
          </h2>
          <p className="text-xs text-[#667068]">
            Dùng khi lập chỉ định và liên thông dữ liệu XML4 / HL7 FHIR R4.
          </p>
        </div>

        <div className="overflow-x-auto rounded-[20px] border border-[#E3E7DF]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F7F4] text-[10px] font-semibold uppercase tracking-wider text-[#667068]">
              <tr className="border-b border-[#E3E7DF]">
                <th className="px-4 py-3">MA_DICH_VU</th>
                <th className="px-4 py-3">MA_CHI_SO</th>
                <th className="px-4 py-3">TEN_CHI_SO</th>
                <th className="px-4 py-3">LOINC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFE9] bg-white">
              {services.map((svc) => (
                <tr key={svc.ma_dich_vu} className="hover:bg-[#F6F7F4]">
                  <td className="px-4 py-3 font-mono font-semibold text-[#1E5337]">
                    {svc.ma_dich_vu}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#2A312C]">{svc.ma_chi_so}</td>
                  <td className="px-4 py-3 font-medium text-[#181C19]">{svc.ten_chi_so}</td>
                  <td className="px-4 py-3 font-mono text-[#5D665F]">
                    {svc.loinc_code} ({svc.loinc_display})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
