import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { ReportHistoryFilters } from "../components/history/ReportHistoryFilters";
import { ReportHistoryTable } from "../components/history/ReportHistoryTable";
import { ReportPagination } from "../components/history/ReportPagination";
import { useToast } from "../context/ToastContext";
import { useWorkstation } from "../context/WorkstationContext";
import { getReport, listReports } from "../services/reportService";
import type { MohReportRecord } from "../types";

const PAGE_SIZE = 15;

export function ReportHistoryPage() {
  const { pushToast } = useToast();
  const { quickSearchQuery, clearQuickSearch, handleOpenHistoryReport } = useWorkstation();

  const [items, setItems] = useState<MohReportRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);

  const [statusFilter, setStatusFilter] = useState("");
  const [maLkQuery, setMaLkQuery] = useState("");
  const [patientIdQuery, setPatientIdQuery] = useState("");

  // Committed query values used when paging
  const [applied, setApplied] = useState({ status: "", ma_lk: "", patient_id: "" });

  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (
    nextOffset: number,
    filters: { status: string; ma_lk: string; patient_id: string }
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await listReports({
        status: filters.status || undefined,
        ma_lk: filters.ma_lk.trim() || undefined,
        patient_id: filters.patient_id.trim() || undefined,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setItems(res.items);
      setTotal(res.total);
      setOffset(res.offset);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách phiếu.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (quickSearchQuery && quickSearchQuery.trim()) {
      const next = { status: "", ma_lk: quickSearchQuery.trim(), patient_id: "" };
      setMaLkQuery(next.ma_lk);
      setStatusFilter("");
      setPatientIdQuery("");
      setApplied(next);
      void load(0, next);
      clearQuickSearch();
    } else {
      void load(0, applied);
    }
  }, [quickSearchQuery]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      status: statusFilter,
      ma_lk: maLkQuery,
      patient_id: patientIdQuery,
    };
    setApplied(next);
    void load(0, next);
  };

  const handleClear = () => {
    setStatusFilter("");
    setMaLkQuery("");
    setPatientIdQuery("");
    const empty = { status: "", ma_lk: "", patient_id: "" };
    setApplied(empty);
    void load(0, empty);
  };

  const handleOpen = async (reportId: string) => {
    setOpeningId(reportId);
    try {
      // List endpoint omits audit_logs; always fetch full record by report_id
      const fullRecord = await getReport(reportId);
      handleOpenHistoryReport(fullRecord);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Không thể mở chi tiết phiếu.");
    } finally {
      setOpeningId(null);
    }
  };

  const startIdx = total === 0 ? 0 : offset + 1;
  const endIdx = Math.min(total, offset + items.length);
  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  return (
    <section className="space-y-4 rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#181C19]">
            Danh sách Phiếu Chẩn đoán
          </h2>
          <p className="text-xs text-[#667068]">
            Quản lý thông tin ca chụp, kết quả sàng lọc, mã bệnh ICD-10 và lịch sử duyệt phiếu
            (không lưu trữ ảnh X-quang gốc). Tổng cộng: <strong className="text-[#181C19]">{total}</strong> phiếu.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(offset, applied)}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2 text-xs font-semibold text-[#2A312C] transition hover:bg-[#E5E8E2]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      </div>

      {/* Filter Bar */}
      <ReportHistoryFilters
        maLkQuery={maLkQuery}
        onMaLkQueryChange={setMaLkQuery}
        patientIdQuery={patientIdQuery}
        onPatientIdQueryChange={setPatientIdQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onSubmit={handleSearch}
        onClear={handleClear}
      />

      {error && (
        <div className="rounded-2xl bg-[#FBEAEA] px-4 py-2.5 text-xs text-[#A12828] ring-1 ring-[#F2C6C6]">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D6DDD2] bg-[#F6F7F4] py-12 text-center text-xs text-[#667068]">
          {loading ? "Đang tải dữ liệu..." : "Không tìm thấy phiếu chẩn đoán nào phù hợp."}
        </div>
      ) : (
        <ReportHistoryTable
          items={items}
          openingId={openingId}
          onOpen={(id) => void handleOpen(id)}
        />
      )}

      {/* Pagination */}
      <ReportPagination
        startIdx={startIdx}
        endIdx={endIdx}
        total={total}
        canPrev={canPrev}
        canNext={canNext}
        loading={loading}
        onPrev={() => void load(Math.max(0, offset - PAGE_SIZE), applied)}
        onNext={() => void load(offset + PAGE_SIZE, applied)}
      />
    </section>
  );
}
