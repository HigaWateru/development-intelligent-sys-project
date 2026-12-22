import { useState } from "react";
import { Search } from "lucide-react";
import type { AppTab } from "../../types";

interface HeaderProps {
  activeTab: AppTab;
  onQuickSearch: (query: string) => void;
}

const HEADER_COPY: Record<AppTab, { title: string; subtitle: string }> = {
  diagnose: {
    title: "Trạm Chẩn đoán X-Quang Phổi",
    subtitle:
      "Hỗ trợ sàng lọc AI • Grad-CAM / Attention • Chuẩn Bộ Y tế (DICOM / XML4 QĐ 130 / FHIR R4)",
  },
  history: {
    title: "Lịch sử Phiếu & Quản lý (RIS)",
    subtitle: "Tra cứu, lọc trạng thái duyệt bác sĩ và mở lại phiếu chẩn đoán trên Workstation.",
  },
  icd10: {
    title: "Tra cứu Mã bệnh ICD-10 & Danh mục BYT",
    subtitle:
      "Bảng mã bệnh học X-quang ngực, mẫu mô tả/kết luận tiếng Việt và danh mục DVKT QĐ 130/QĐ-BYT.",
  },
};

export function Header({ activeTab, onQuickSearch }: HeaderProps) {
  const [searchValue, setSearchValue] = useState("");
  const copy = HEADER_COPY[activeTab];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onQuickSearch(searchValue.trim());
  };

  return (
    <header className="no-print mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      {/* Contextual Title */}
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-[#181C19] sm:text-2xl">
          {copy.title}
        </h1>
        <p className="mt-0.5 text-xs text-[#667068] sm:text-[13px]">{copy.subtitle}</p>
      </div>

      {/* Quick Search Pill */}
      <form onSubmit={handleSubmit} className="relative w-full md:w-72">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#737C75]" />
        <input
          type="text"
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
          placeholder="Tìm nhanh theo MA_LK..."
          className="w-full rounded-full border border-[#DFE4DC] bg-white py-2.5 pr-4 pl-10 text-xs text-[#181C19] shadow-[0_1px_6px_rgba(20,28,22,0.03)] placeholder:text-[#868F88] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
        />
      </form>
    </header>
  );
}
