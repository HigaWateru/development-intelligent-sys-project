import { FolderOpen, Loader2 } from "lucide-react";
import type { MohReportRecord } from "../../types";

interface ReportHistoryTableProps {
  items: MohReportRecord[];
  openingId: string | null;
  onOpen: (reportId: string) => void;
}

export function ReportHistoryTable({ items, openingId, onOpen }: ReportHistoryTableProps) {
  return (
    <div className="overflow-x-auto rounded-[20px] border border-[#E3E7DF]">
      <table className="w-full text-left text-xs">
        <thead className="bg-[#F6F7F4] text-[10px] font-semibold uppercase tracking-wider text-[#667068]">
          <tr className="border-b border-[#E3E7DF]">
            <th className="px-3.5 py-3">Mã phiếu</th>
            <th className="px-3.5 py-3">Mã lượt khám</th>
            <th className="px-3.5 py-3">Mã bệnh nhân</th>
            <th className="px-3.5 py-3">Dịch vụ</th>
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
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ${
                    row.status === "final"
                      ? "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC]"
                      : row.status === "amended"
                        ? "bg-[#181C19] text-[#DCE9D5] ring-[#181C19]"
                        : "bg-[#FBF3E2] text-[#8C5811] ring-[#EBD3A4]"
                  }`}
                >
                  {row.status === "final"
                    ? "Đã ký"
                    : row.status === "amended"
                      ? "Hiệu chỉnh"
                      : "Chờ duyệt"}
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
                  onClick={() => onOpen(row.report_id)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#DCE9D5] px-3 py-1.5 text-[11px] font-semibold text-[#1E3624] transition hover:bg-[#CBE0C1] disabled:opacity-50"
                >
                  {openingId === row.report_id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5" />
                  )}
                  Mở phiếu
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
