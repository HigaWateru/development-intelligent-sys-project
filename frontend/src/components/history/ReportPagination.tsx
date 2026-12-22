import { ChevronLeft, ChevronRight } from "lucide-react";

interface ReportPaginationProps {
  startIdx: number;
  endIdx: number;
  total: number;
  canPrev: boolean;
  canNext: boolean;
  loading: boolean;
  onPrev: () => void;
  onNext: () => void;
}

export function ReportPagination({
  startIdx,
  endIdx,
  total,
  canPrev,
  canNext,
  loading,
  onPrev,
  onNext,
}: ReportPaginationProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#667068]">
      <span>
        Hiển thị <strong className="text-[#181C19]">{startIdx}</strong>–
        <strong className="text-[#181C19]">{endIdx}</strong> trên tổng{" "}
        <strong className="text-[#181C19]">{total}</strong> phiếu
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!canPrev || loading}
          onClick={onPrev}
          className="inline-flex items-center gap-1 rounded-full border border-[#DDE2D9] bg-white px-3 py-1.5 font-medium text-[#2A312C] hover:bg-[#F2F4F0] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Trang trước
        </button>
        <button
          type="button"
          disabled={!canNext || loading}
          onClick={onNext}
          className="inline-flex items-center gap-1 rounded-full border border-[#DDE2D9] bg-white px-3 py-1.5 font-medium text-[#2A312C] hover:bg-[#F2F4F0] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Trang sau
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
