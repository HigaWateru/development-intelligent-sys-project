import { useState } from "react";
import {
  CheckCircle2,
  Code2,
  Download,
  FileCode2,
  FileJson,
  ShieldAlert,
  UserCheck,
  X,
} from "lucide-react";
import { exportReport } from "../api/client";
import type { CatalogEntry, ReportSource, ReportStatus } from "../types/api";

interface DoctorReviewPanelProps {
  reportId: string | null;
  status: ReportStatus;
  reportSource: ReportSource | null;
  findingsEn: string;
  impressionEn: string;
  moTaVi: string;
  onMoTaViChange: (val: string) => void;
  ketLuanVi: string;
  onKetLuanViChange: (val: string) => void;
  selectedIcd10: string[];
  onSelectedIcd10Change: (codes: string[]) => void;
  maBsDocKq: string;
  onMaBsDocKqChange: (val: string) => void;
  catalog: CatalogEntry[];
  isSavingReview: boolean;
  onFinalize: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export function DoctorReviewPanel({
  reportId,
  status,
  reportSource,
  findingsEn,
  impressionEn,
  moTaVi,
  onMoTaViChange,
  ketLuanVi,
  onKetLuanViChange,
  selectedIcd10,
  onSelectedIcd10Change,
  maBsDocKq,
  onMaBsDocKqChange,
  catalog,
  isSavingReview,
  onFinalize,
  onError,
  onSuccess,
}: DoctorReviewPanelProps) {
  const [previewModal, setPreviewModal] = useState<{
    title: string;
    content: string;
    filename: string;
    contentType: string;
  } | null>(null);

  const uniqueCatalogByCode = catalog.filter(
    (item, idx, arr) => arr.findIndex((x) => x.icd10_code === item.icd10_code) === idx
  );

  const toggleIcd10 = (code: string) => {
    if (selectedIcd10.includes(code)) {
      onSelectedIcd10Change(selectedIcd10.filter((c) => c !== code));
    } else {
      onSelectedIcd10Change([...selectedIcd10, code]);
    }
  };

  const handleExport = async (format: "xml130" | "fhir_json", previewOnly: boolean) => {
    if (!reportId) return;
    try {
      const allowPrelim = status === "preliminary";
      const result = await exportReport(reportId, format, allowPrelim);
      if (previewOnly) {
        setPreviewModal({
          title:
            format === "xml130"
              ? `Xem trước XML4 (QĐ 130/QĐ-BYT) — Trạng thái: ${result.statusHeader}`
              : `Xem trước HL7 FHIR R4 Bundle — Trạng thái: ${result.statusHeader}`,
          content: result.content,
          filename: result.filename,
          contentType: result.contentType,
        });
      } else {
        const blob = new Blob([result.content], { type: result.contentType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = result.filename;
        a.click();
        URL.revokeObjectURL(url);
        onSuccess(`Đã tải xuống ${result.filename}`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Xuất file thất bại.");
    }
  };

  const statusBadgeClass =
    status === "final"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : status === "amended"
        ? "bg-indigo-50 text-indigo-700 ring-indigo-200"
        : "bg-amber-50 text-amber-700 ring-amber-200";

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <UserCheck className="h-4 w-4 text-teal-600" />
          Báo cáo Y khoa &amp; Duyệt Bác sĩ (Human-in-the-Loop)
        </h2>
        <div className="flex items-center gap-2 text-xs">
          {reportSource && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
              Nguồn: {reportSource === "vlm" ? "VLM Streaming" : "Template VN Fallback"}
            </span>
          )}
          {reportId && (
            <span
              className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ring-1 ${statusBadgeClass}`}
            >
              {status}
            </span>
          )}
        </div>
      </div>

      {/* Optional English VLM Stream output */}
      {(findingsEn || impressionEn) && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <p className="mb-1 font-semibold text-slate-700">
            Báo cáo gốc tiếng Anh (VLM / Học thuật — CheXbert &amp; ROUGE-L)
          </p>
          {findingsEn && (
            <p className="text-slate-600">
              <strong className="text-slate-800">Findings:</strong> {findingsEn}
            </p>
          )}
          {impressionEn && (
            <p className="mt-1 text-slate-600">
              <strong className="text-slate-800">Impression:</strong> {impressionEn}
            </p>
          )}
        </div>
      )}

      {/* Vietnamese editable report fields */}
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Mô tả tổn thương (<code className="font-mono text-teal-700">MO_TA</code> — Tiếng Việt)
          </label>
          <textarea
            rows={3}
            value={moTaVi}
            onChange={(e) => onMoTaViChange(e.target.value)}
            placeholder="Nội dung mô tả X-quang ngực..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Kết luận (<code className="font-mono text-teal-700">KET_LUAN</code> — Tiếng Việt)
          </label>
          <textarea
            rows={2}
            value={ketLuanVi}
            onChange={(e) => onKetLuanViChange(e.target.value)}
            placeholder="Kết luận chẩn đoán hình ảnh..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>

        {/* ICD-10 Multi-select Chips */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700">
            Mã bệnh ICD-10 (Bộ Y tế) — đã chọn: {selectedIcd10.length}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {uniqueCatalogByCode.map((item) => {
              const active = selectedIcd10.includes(item.icd10_code);
              return (
                <button
                  key={item.icd10_code}
                  type="button"
                  onClick={() => toggleIcd10(item.icd10_code)}
                  title={item.icd10_name_vi}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? "bg-teal-600 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <span className="font-mono">{item.icd10_code}</span> · {item.label_vi}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Mã bác sĩ đọc kết quả (<code className="font-mono text-teal-700">MA_BS_DOC_KQ</code>)
            </label>
            <input
              type="text"
              value={maBsDocKq}
              onChange={(e) => onMaBsDocKqChange(e.target.value)}
              placeholder="VD: 012345/BYT-CCHN"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={!reportId || isSavingReview || !moTaVi.trim() || !ketLuanVi.trim()}
              onClick={onFinalize}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <CheckCircle2 className="h-4 w-4" />
              {status === "preliminary" ? "Ký xác nhận (Chốt Final)" : "Cập nhật (Amended)"}
            </button>
          </div>
        </div>
      </div>

      {/* Export Bar */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          disabled={!reportId}
          onClick={() => handleExport("xml130", true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Code2 className="h-3.5 w-3.5 text-teal-600" />
          Xem XML4
        </button>
        <button
          type="button"
          disabled={!reportId}
          onClick={() => handleExport("xml130", false)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40"
        >
          <FileCode2 className="h-3.5 w-3.5" />
          Xuất XML4 (QĐ 130)
        </button>
        <button
          type="button"
          disabled={!reportId}
          onClick={() => handleExport("fhir_json", true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Code2 className="h-3.5 w-3.5 text-indigo-600" />
          Xem FHIR R4
        </button>
        <button
          type="button"
          disabled={!reportId}
          onClick={() => handleExport("fhir_json", false)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-40"
        >
          <FileJson className="h-3.5 w-3.5" />
          Xuất HL7 FHIR R4
        </button>
      </div>

      {/* Medical Disclaimer */}
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <p>
          <strong>Cảnh báo y khoa:</strong> Công cụ chỉ hỗ trợ sàng lọc bằng AI (AI-assisted
          screening only), không thay thế chẩn đoán chuyên môn của bác sĩ chẩn đoán hình ảnh. Mọi
          phiếu ở trạng thái <code>preliminary</code> cần được bác sĩ xác nhận trước khi gửi liên
          thông chính thức.
        </p>
      </div>

      {/* XML4 / FHIR Preview Modal */}
      {previewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">{previewModal.title}</h3>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs text-slate-100">
              {previewModal.content}
            </pre>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([previewModal.content], {
                    type: previewModal.contentType,
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = previewModal.filename;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Download className="h-3.5 w-3.5" />
                Tải xuống {previewModal.filename}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
