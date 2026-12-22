import { useEffect, useState } from "react";
import { FolderOpen, RefreshCw } from "lucide-react";
import { listReports } from "../api/client";
import type { MohReportRecord } from "../types/api";

interface ReportHistoryPanelProps {
  onOpenReport: (record: MohReportRecord) => void;
}

export function ReportHistoryPanel({ onOpenReport }: ReportHistoryPanelProps) {
  const [items, setItems] = useState<MohReportRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listReports({ limit: 30, offset: 0 });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách phiếu.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Lịch sử phiếu chẩn đoán (SQLite)
          </h2>
          <p className="text-xs text-slate-500">Tổng cộng: {total} phiếu</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
      )}

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-xs text-slate-400">
          Chưa có phiếu chẩn đoán nào.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-medium">Mã phiếu</th>
                <th className="py-2 pr-3 font-medium">MA_LK</th>
                <th className="py-2 pr-3 font-medium">ICD-10</th>
                <th className="py-2 pr-3 font-medium">Trạng thái</th>
                <th className="py-2 pr-3 font-medium">Bác sĩ duyệt</th>
                <th className="py-2 pr-3 font-medium">Thời gian</th>
                <th className="py-2 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row) => (
                <tr key={row.report_id} className="hover:bg-slate-50">
                  <td className="py-2.5 pr-3 font-mono font-medium text-slate-800">
                    {row.report_id}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700">{row.ma_lk}</td>
                  <td className="py-2.5 pr-3">
                    <div className="flex flex-wrap gap-1">
                      {row.icd10_codes.map((code) => (
                        <span
                          key={code}
                          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        row.status === "final"
                          ? "bg-emerald-100 text-emerald-700"
                          : row.status === "amended"
                            ? "bg-indigo-100 text-indigo-700"
                            : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">{row.ma_bs_doc_kq || "—"}</td>
                  <td className="py-2.5 pr-3 text-slate-500">
                    {new Date(row.created_at).toLocaleString("vi-VN")}
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenReport(row)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 font-medium text-teal-700 hover:bg-teal-100"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Mở duyệt
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
