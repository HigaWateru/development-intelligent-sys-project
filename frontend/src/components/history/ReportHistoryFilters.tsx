import { Search, X } from "lucide-react";

interface ReportHistoryFiltersProps {
  maLkQuery: string;
  onMaLkQueryChange: (val: string) => void;
  patientIdQuery: string;
  onPatientIdQueryChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClear: () => void;
}

export function ReportHistoryFilters({
  maLkQuery,
  onMaLkQueryChange,
  patientIdQuery,
  onPatientIdQueryChange,
  statusFilter,
  onStatusFilterChange,
  onSubmit,
  onClear,
}: ReportHistoryFiltersProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="grid grid-cols-1 gap-2.5 rounded-[20px] border border-[#E3E7DF] bg-[#F6F7F4] p-3 sm:grid-cols-12"
    >
      <div className="relative sm:col-span-4">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7D867F]" />
        <input
          type="text"
          value={maLkQuery}
          onChange={(e) => onMaLkQueryChange(e.target.value)}
          placeholder="Tìm theo MA_LK..."
          className="w-full rounded-full border border-[#DDE2D9] bg-white py-2 pr-3 pl-9 text-xs text-[#181C19] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
        />
      </div>
      <div className="relative sm:col-span-3">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7D867F]" />
        <input
          type="text"
          value={patientIdQuery}
          onChange={(e) => onPatientIdQueryChange(e.target.value)}
          placeholder="Tìm theo Patient ID..."
          className="w-full rounded-full border border-[#DDE2D9] bg-white py-2 pr-3 pl-9 text-xs text-[#181C19] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
        />
      </div>
      <div className="sm:col-span-2">
        <select
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value)}
          className="w-full rounded-full border border-[#DDE2D9] bg-white px-3 py-2 text-xs text-[#181C19] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="preliminary">preliminary (Bản nháp)</option>
          <option value="final">final (Đã ký)</option>
          <option value="amended">amended (Hiệu chỉnh)</option>
        </select>
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <button
          type="submit"
          className="flex-1 rounded-full bg-[#181C19] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2B322D]"
        >
          Tìm kiếm
        </button>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center justify-center rounded-full border border-[#DDE2D9] bg-white px-3 py-2 text-xs font-medium text-[#5D665F] transition hover:bg-[#E5E8E2]"
          title="Xóa bộ lọc"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </form>
  );
}
