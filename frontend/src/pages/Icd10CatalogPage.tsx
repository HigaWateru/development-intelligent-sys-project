import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { CatalogSummaryStrip } from "../components/catalog/CatalogSummaryStrip";
import { MohServicesTable } from "../components/catalog/MohServicesTable";
import { PathologyCard } from "../components/catalog/PathologyCard";
import { useWorkstation } from "../context/WorkstationContext";

const CHAPTER_FILTERS = [
  { id: "ALL", label: "Tất cả" },
  { id: "J", label: "Hô hấp (J)" },
  { id: "I", label: "Tim mạch (I)" },
  { id: "R", label: "Dấu hiệu CĐHA (R)" },
  { id: "S", label: "Chấn thương (S)" },
  { id: "Z", label: "Khác (Z)" },
] as const;

export function Icd10CatalogPage() {
  const {
    catalogResponse,
    reportId: activeReportId,
    selectedIcd10,
    handleToggleIcd10OnReport,
  } = useWorkstation();

  const [query, setQuery] = useState("");
  const [chapter, setChapter] = useState<string>("ALL");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const pathologies = catalogResponse?.pathologies ?? [];
  const services = catalogResponse?.services ?? [];

  const uniqueCodeCount = useMemo(
    () => new Set(pathologies.map((p) => p.icd10_code.trim()).filter(Boolean)).size,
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
      <CatalogSummaryStrip
        pathologyCount={pathologies.length}
        uniqueCodeCount={uniqueCodeCount}
        serviceCount={services.length}
      />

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
            {filteredPathologies.map((item) => (
              <PathologyCard
                key={`${item.ai_label}-${item.icd10_code}`}
                item={item}
                copiedKey={copiedKey}
                activeReportId={activeReportId}
                alreadyAdded={selectedIcd10.includes(item.icd10_code)}
                onCopy={handleCopy}
                onToggleIcd10OnReport={handleToggleIcd10OnReport}
              />
            ))}
          </div>
        )}
      </section>

      {/* MOH Technical Services Table */}
      <MohServicesTable services={services} />
    </div>
  );
}
