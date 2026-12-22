import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { getReport, listReports } from "../api/client";
import type { MohReportRecord } from "../types/api";

const PAGE_SIZE = 15;

interface ReportHistoryPanelProps {
  quickSearch?: string;
  onQuickSearchConsumed?: () => void;
  onOpenReport: (record: MohReportRecord) => void;
  onError: (msg: string) => void;
}

export function ReportHistoryPanel({
  quickSearch,
  onQuickSearchConsumed,
  onOpenReport,
  onError,
}: ReportHistoryPanelProps) {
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
    if (quickSearch && quickSearch.trim()) {
      const next = { status: "", ma_lk: quickSearch.trim(), patient_id: "" };
      setMaLkQuery(next.ma_lk);
      setStatusFilter("");
      setPatientIdQuery("");
      setApplied(next);
      void load(0, next);
      onQuickSearchConsumed?.();
    } else {
      void load(0, applied);
    }
  }, [quickSearch]);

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
      onOpenReport(fullRecord);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Không thể mở chi tiết phiếu.");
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
            Danh sách Phiếu Chẩn đoán (SQLite)
          </h2>
          <p className="text-xs text-[#667068]">
            Lưu trữ nhẹ metadata, kết quả phân loại, ICD-10, heatmap &amp; audit trail (không lưu ảnh
            X-quang gốc). Tổng cộng: <strong className="text-[#181C19]">{total}</strong> phiếu.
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
      <form
        onSubmit={handleSearch}
        className="grid grid-cols-1 gap-2.5 rounded-[20px] border border-[#E3E7DF] bg-[#F6F7F4] p-3 sm:grid-cols-12"
      >
        <div className="relative sm:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7D867F]" />
          <input
            type="text"
            value={maLkQuery}
            onChange={(e) => setMaLkQuery(e.target.value)}
            placeholder="Tìm theo MA_LK..."
            className="w-full rounded-full border border-[#DDE2D9] bg-white py-2 pr-3 pl-9 text-xs text-[#181C19] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          />
        </div>
        <div className="relative sm:col-span-3">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7D867F]" />
          <input
            type="text"
            value={patientIdQuery}
            onChange={(e) => setPatientIdQuery(e.target.value)}
            placeholder="Tìm theo Patient ID..."
            className="w-full rounded-full border border-[#DDE2D9] bg-white py-2 pr-3 pl-9 text-xs text-[#181C19] focus:border-[#5D7A63] focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          />
        </div>
        <div className="sm:col-span-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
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
            onClick={handleClear}
            className="inline-flex items-center justify-center rounded-full border border-[#DDE2D9] bg-white px-3 py-2 text-xs font-medium text-[#5D665F] transition hover:bg-[#E5E8E2]"
            title="Xóa bộ lọc"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>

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
        <div className="overflow-x-auto rounded-[20px] border border-[#E3E7DF]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F7F4] text-[10px] font-semibold uppercase tracking-wider text-[#667068]">
              <tr className="border-b border-[#E3E7DF]">
                <th className="px-3.5 py-3">Mã phiếu</th>
                <th className="px-3.5 py-3">MA_LK</th>
                <th className="px-3.5 py-3">Patient ID</th>
                <th className="px-3.5 py-3">Mã DVKT</th>
                <th className="px-3.5 py-3">ICD-10</th>
                <th className="px-3.5 py-3">Trạng thái</th>
                <th className="px-3.5 py-3">Bác sĩ duyệt</th>
                <th className="px-3.5 py-3">Thời gian</th>
                <th className="px-3.5 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFE9] bg-white">
              {items.map((row) => (
                <tr key={row.report_id} className="transition hover:bg-[#F3F7F1]">
                  <td className="px-3.5 py-3 font-mono font-semibold text-[#181C19]">
                    {row.report_id}
                  </td>
                  <td className="px-3.5 py-3 font-semibold text-[#2A312C]">{row.ma_lk}</td>
                  <td className="px-3.5 py-3 font-mono text-[11px] text-[#5D665F]">
                    {row.dicom_metadata.patient_id || "—"}
                  </td>
                  <td className="px-3.5 py-3 font-mono text-[11px] text-[#5D665F]">
                    {row.ma_dich_vu}
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="flex max-w-[180px] flex-wrap gap-1">
                      {row.icd10_codes.length === 0 ? (
                        <span className="text-[#9AA29C]">—</span>
                      ) : (
                        row.icd10_codes.map((code) => (
                          <span
                            key={code}
                            className="rounded-md bg-[#F2F4F0] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#181C19] ring-1 ring-[#DDE2D9]"
                          >
                            {code}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="px-3.5 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ring-1 ${
                        row.status === "final"
                          ? "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC]"
                          : row.status === "amended"
                            ? "bg-[#181C19] text-[#DCE9D5] ring-[#181C19]"
                            : "bg-[#FBF3E2] text-[#8C5811] ring-[#EBD3A4]"
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-3.5 py-3 font-mono text-[11px] text-[#5D665F]">
                    {row.ma_bs_doc_kq || "—"}
                  </td>
                  <td className="px-3.5 py-3 whitespace-nowrap font-mono text-[11px] text-[#6E7770]">
                    {new Date(row.created_at).toLocaleString("vi-VN")}
                  </td>
                  <td className="px-3.5 py-3 text-right">
                    <button
                      type="button"
                      disabled={openingId === row.report_id}
                      onClick={() => void handleOpen(row.report_id)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#DCE9D5] px-3 py-1.5 text-[11px] font-semibold text-[#1E3624] transition hover:bg-[#CBE0C1] disabled:opacity-50"
                    >
                      {openingId === row.report_id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="h-3.5 w-3.5" />
                      )}
                      Mở Workstation
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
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
            onClick={() => void load(Math.max(0, offset - PAGE_SIZE), applied)}
            className="inline-flex items-center gap-1 rounded-full border border-[#DDE2D9] bg-white px-3 py-1.5 font-medium text-[#2A312C] hover:bg-[#F2F4F0] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Trang trước
          </button>
          <button
            type="button"
            disabled={!canNext || loading}
            onClick={() => void load(offset + PAGE_SIZE, applied)}
            className="inline-flex items-center gap-1 rounded-full border border-[#DDE2D9] bg-white px-3 py-1.5 font-medium text-[#2A312C] hover:bg-[#F2F4F0] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Trang sau
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
