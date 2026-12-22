import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  FileCode2,
  FileJson,
  History,
  Printer,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { ApiError, exportReport } from "../api/client";
import type {
  AuditLogEntry,
  ReportSource,
  ReportStatus,
} from "../types/api";
import { ExportPreviewModal } from "./ExportPreviewModal";

interface DoctorReviewPanelProps {
  reportId: string | null;
  status: ReportStatus;
  reportSource: ReportSource | null;
  isVlmStreaming: boolean;
  reportTtftMs: number | null;
  reportLatencyMs: number | null;
  findingsEn: string;
  impressionEn: string;
  moTaVi: string;
  onMoTaViChange: (val: string) => void;
  ketLuanVi: string;
  onKetLuanViChange: (val: string) => void;
  maBsDocKq: string;
  onMaBsDocKqChange: (val: string) => void;
  auditLogs: AuditLogEntry[];
  isSavingReview: boolean;
  onFinalize: () => void;
  onRefreshReport: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

function formatAuditActionLabel(action: string): string {
  switch (action) {
    case "ai_generated":
      return "Hệ thống AI sinh bản nháp";
    case "doctor_review_final":
      return "Bác sĩ ký xác nhận (Final)";
    case "doctor_review_amended":
      return "Bác sĩ hiệu chỉnh (Amended)";
    case "exported_xml130":
      return "Xuất XML4 (QĐ 130/QĐ-BYT)";
    case "exported_fhir_json":
      return "Xuất HL7 FHIR R4 Bundle";
    default:
      return action;
  }
}

export function DoctorReviewPanel({
  reportId,
  status,
  reportSource,
  isVlmStreaming,
  reportTtftMs,
  reportLatencyMs,
  findingsEn,
  impressionEn,
  moTaVi,
  onMoTaViChange,
  ketLuanVi,
  onKetLuanViChange,
  maBsDocKq,
  onMaBsDocKqChange,
  auditLogs,
  isSavingReview,
  onFinalize,
  onRefreshReport,
  onError,
  onSuccess,
}: DoctorReviewPanelProps) {
  const [physicianError, setPhysicianError] = useState<string | null>(null);
  const [showAudit, setShowAudit] = useState(true);
  const [copiedId, setCopiedId] = useState(false);
  const [xmlConflictMsg, setXmlConflictMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const [previewModal, setPreviewModal] = useState<{
    title: string;
    format: "xml130" | "fhir_json";
    content: string;
    filename: string;
    contentType: string;
    statusHeader: string;
  } | null>(null);

  const handleCopyReportId = () => {
    if (!reportId) return;
    void navigator.clipboard.writeText(reportId);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleSubmitReview = () => {
    if (!maBsDocKq.trim()) {
      setPhysicianError(
        "Bắt buộc nhập mã CCHN bác sĩ đọc kết quả (VD: 012345/BYT-CCHN) trước khi ký xác nhận."
      );
      return;
    }
    setPhysicianError(null);
    setXmlConflictMsg(null);
    onFinalize();
  };

  const handleExport = async (
    format: "xml130" | "fhir_json",
    previewOnly: boolean,
    allowPreliminary: boolean
  ) => {
    if (!reportId) return;
    setIsExporting(true);
    try {
      const result = await exportReport(reportId, format, allowPreliminary);
      if (format === "xml130" && !allowPreliminary) {
        setXmlConflictMsg(null);
      }

      if (previewOnly) {
        setPreviewModal({
          title:
            format === "xml130"
              ? allowPreliminary
                ? "Xem trước XML4 Bản nháp (Demo — QĐ 130/QĐ-BYT)"
                : "Xem trước XML4 Chính thức (QĐ 130/QĐ-BYT)"
              : "Xem trước HL7 FHIR R4 Bundle (JSON)",
          format,
          content: result.content,
          filename: result.filename,
          contentType: result.contentType,
          statusHeader: result.statusHeader,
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
      onRefreshReport();
    } catch (err) {
      if (err instanceof ApiError && err.code === "REPORT_NOT_FINALIZED") {
        setXmlConflictMsg(err.message);
      }
      onError(err instanceof Error ? err.message : "Xuất dữ liệu thất bại.");
    } finally {
      setIsExporting(false);
    }
  };

  const statusMeta =
    status === "final"
      ? {
          label: "Đã ký xác nhận (final)",
          cls: "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC]",
        }
      : status === "amended"
        ? {
            label: "Đã hiệu chỉnh (amended)",
            cls: "bg-[#E5E8E2] text-[#181C19] ring-[#C9CFC6]",
          }
        : {
            label: "Bản nháp AI (preliminary)",
            cls: "bg-[#FBF3E2] text-[#8C5811] ring-[#EBD3A4]",
          };

  const sourceMeta =
    reportSource === "vlm"
      ? { label: "VLM Stream", cls: "bg-[#DCE9D5] text-[#1E3624] ring-[#C2D8B8]" }
      : reportSource === "disabled"
        ? { label: "Tắt báo cáo", cls: "bg-[#F2F4F0] text-[#5D665F] ring-[#DDE2D9]" }
        : reportSource === "template_fallback"
          ? { label: "Template Tiếng Việt", cls: "bg-[#EBF0EE] text-[#354E45] ring-[#CDD8D3]" }
          : null;

  return (
    <section className="space-y-4 rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEDE7] pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#181C19] text-[#DCE9D5]">
            <UserCheck className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#181C19]">
              Báo cáo Y khoa &amp; Duyệt Bác sĩ
            </h2>
            <p className="text-[11px] text-[#6E7770]">Quy trình Human-in-the-Loop bắt buộc</p>
          </div>
          {reportId && (
            <button
              type="button"
              onClick={handleCopyReportId}
              className="inline-flex items-center gap-1 rounded-full bg-[#F2F4F0] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#2A312C] ring-1 ring-[#DDE2D9] transition hover:bg-[#E5E8E2]"
              title="Sao chép mã phiếu"
            >
              {reportId}
              {copiedId ? (
                <Check className="h-3 w-3 text-[#255C3F]" />
              ) : (
                <Copy className="h-3 w-3 text-[#7D867F]" />
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {sourceMeta && (
            <span className={`rounded-full px-2.5 py-1 font-semibold ring-1 ${sourceMeta.cls}`}>
              {sourceMeta.label}
            </span>
          )}
          {reportId && (
            <span className={`rounded-full px-2.5 py-1 font-semibold ring-1 ${statusMeta.cls}`}>
              {statusMeta.label}
            </span>
          )}
        </div>
      </div>

      {/* Disabled report banner */}
      {reportSource === "disabled" && (
        <div className="rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2.5 text-xs text-[#4C564F]">
          Chế độ sinh báo cáo tự động đang tắt (<code>generate_report=false</code>). Bác sĩ có thể
          tự nhập nội dung <code>MO_TA</code> và <code>KET_LUAN</code> bên dưới để ký xác nhận.
        </div>
      )}

      {/* Signature Soft Botanical Sage AI Insights Panel (VLM Stream) */}
      {(isVlmStreaming || findingsEn || impressionEn) && (
        <div className="rounded-[20px] bg-gradient-to-br from-[#E2EEDC] via-[#D8E7D0] to-[#CBE0C1] p-4 text-xs text-[#18211A] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] ring-1 ring-[#C0D6B6]">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 font-bold text-[#1A2E1F]">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/80 text-[#255C3F] shadow-xs">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              AI Insights — Báo cáo tiếng Anh (VLM Stream)
            </p>
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#23402A]">
              {reportTtftMs !== null && (
                <span className="rounded-full bg-white/70 px-2 py-0.5">
                  TTFT: {Math.round(reportTtftMs)} ms
                </span>
              )}
              {reportLatencyMs !== null && reportLatencyMs > 0 && (
                <span className="rounded-full bg-white/70 px-2 py-0.5">
                  Latency: {Math.round(reportLatencyMs)} ms
                </span>
              )}
            </div>
          </div>
          <div className="space-y-1.5 rounded-2xl bg-white/60 p-3 leading-relaxed text-[#223026] backdrop-blur-xs">
            {(findingsEn || isVlmStreaming) && (
              <p>
                <strong className="text-[#142017]">Findings:</strong> {findingsEn}
                {isVlmStreaming && !impressionEn && <span className="animate-stream-cursor" />}
              </p>
            )}
            {impressionEn && (
              <p>
                <strong className="text-[#142017]">Impression:</strong> {impressionEn}
                {isVlmStreaming && <span className="animate-stream-cursor" />}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Physician Review Form */}
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
            Mô tả hình ảnh (<code className="font-mono text-[#2D6A4F]">MO_TA</code> — Tiếng Việt)
            <span className="ml-1 text-[#C23B3B]">*</span>
          </label>
          <textarea
            rows={3}
            value={moTaVi}
            onChange={(e) => onMoTaViChange(e.target.value)}
            placeholder="Nhập hoặc hiệu chỉnh mô tả tổn thương X-quang ngực..."
            className="w-full rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
            Kết luận (<code className="font-mono text-[#2D6A4F]">KET_LUAN</code> — Tiếng Việt)
            <span className="ml-1 text-[#C23B3B]">*</span>
          </label>
          <textarea
            rows={2}
            value={ketLuanVi}
            onChange={(e) => onKetLuanViChange(e.target.value)}
            placeholder="Nhập hoặc hiệu chỉnh kết luận chẩn đoán hình ảnh..."
            className="w-full rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
          />
        </div>

        {/* Physician CCHN & Sign-off */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
              Mã CCHN bác sĩ đọc kết quả (
              <code className="font-mono text-[#2D6A4F]">MA_BS_DOC_KQ</code>)
              <span className="ml-1 text-[#C23B3B]">*</span>
            </label>
            <input
              type="text"
              value={maBsDocKq}
              onChange={(e) => {
                onMaBsDocKqChange(e.target.value);
                if (physicianError && e.target.value.trim()) setPhysicianError(null);
              }}
              placeholder="VD: 012345/BYT-CCHN"
              className={`w-full rounded-2xl border bg-[#F6F7F4] px-3.5 py-2.5 text-sm text-[#181C19] focus:bg-white focus:outline-none focus:ring-2 ${
                physicianError
                  ? "border-[#DF8A8A] focus:border-[#C23B3B] focus:ring-[#FBEAEA]"
                  : "border-[#DDE2D9] focus:border-[#5D7A63] focus:ring-[#DCE9D5]"
              }`}
            />
            {physicianError && (
              <p className="mt-1 text-[11px] font-medium text-[#A12828]">{physicianError}</p>
            )}
          </div>

          <div className="flex items-start sm:col-span-5 sm:pt-5">
            <button
              type="button"
              disabled={!reportId || isSavingReview || !moTaVi.trim() || !ketLuanVi.trim()}
              onClick={handleSubmitReview}
              className={`flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(24,28,25,0.14)] transition disabled:cursor-not-allowed disabled:bg-[#C6CCC3] disabled:text-[#5F6761] disabled:shadow-none ${
                status === "preliminary"
                  ? "bg-[#255C3F] hover:bg-[#1E4B33]"
                  : "bg-[#181C19] hover:bg-[#2B322D]"
              }`}
            >
              <CheckCircle2 className="h-4 w-4" />
              {isSavingReview
                ? "Đang lưu..."
                : status === "preliminary"
                  ? "Ký xác nhận (Final)"
                  : "Lưu hiệu chỉnh (Amended)"}
            </button>
          </div>
        </div>
      </div>

      {/* Audit Trail Timeline */}
      {reportId && (
        <div className="rounded-[20px] border border-[#E3E7DF] bg-[#F6F7F4]">
          <button
            type="button"
            onClick={() => setShowAudit((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#2A312C] hover:text-[#181C19]"
          >
            <span className="inline-flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[#2D6A4F]" />
              Lịch sử kiểm duyệt (Audit Trail) — {auditLogs.length} sự kiện
            </span>
            {showAudit ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showAudit && (
            <div className="clinical-scroll max-h-40 space-y-1.5 overflow-y-auto border-t border-[#E3E7DF] px-3.5 py-2.5 text-[11px]">
              {auditLogs.length === 0 ? (
                <p className="text-[#737C75]">Chưa có bản ghi kiểm duyệt.</p>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-[#E7EAE4]"
                  >
                    <div>
                      <span className="font-semibold text-[#181C19]">
                        {formatAuditActionLabel(log.action)}
                      </span>
                      <span className="ml-1.5 rounded-full bg-[#DCE9D5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1E3624]">
                        {log.actor}
                      </span>
                      {log.detail && (
                        <p className="mt-0.5 font-mono text-[10px] text-[#6E7770]">{log.detail}</p>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-[#868F88] tabular-nums">
                      {new Date(log.created_at).toLocaleString("vi-VN")}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Export MOH Standards Bar */}
      <div className="space-y-2.5 border-t border-[#EAEDE7] pt-3.5">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6860]">
          Xuất dữ liệu chuẩn Bộ Y tế &amp; In phiếu kết quả
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!reportId || isExporting}
            onClick={() => void handleExport("xml130", true, false)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#181C19] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#2B322D] disabled:cursor-not-allowed disabled:bg-[#C6CCC3] disabled:text-[#5F6761]"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Xem trước / Tải XML4
          </button>

          {status !== "preliminary" && (
            <button
              type="button"
              disabled={!reportId || isExporting}
              onClick={() => void handleExport("xml130", false, false)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE2D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#2A312C] transition hover:bg-[#F2F4F0] disabled:opacity-40"
            >
              <Code2 className="h-3.5 w-3.5 text-[#2D6A4F]" />
              Tải XML4 (.xml)
            </button>
          )}

          {status === "preliminary" && (
            <button
              type="button"
              disabled={!reportId || isExporting}
              onClick={() => void handleExport("xml130", true, true)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition disabled:opacity-40 ${
                xmlConflictMsg
                  ? "bg-[#C48224] text-white ring-2 ring-[#EBD3A4] hover:bg-[#A66D1B]"
                  : "border border-[#EBD3A4] bg-[#FBF3E2] text-[#8C5811] hover:bg-[#F5E8CB]"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Xem trước bản nháp (Demo)
            </button>
          )}

          <button
            type="button"
            disabled={!reportId || isExporting}
            onClick={() => void handleExport("fhir_json", true, status === "preliminary")}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#C2D8B8] bg-[#DCE9D5] px-3.5 py-2 text-xs font-semibold text-[#1E3624] transition hover:bg-[#CEE0C5] disabled:opacity-40"
          >
            <Code2 className="h-3.5 w-3.5" />
            Xem FHIR R4
          </button>

          <button
            type="button"
            disabled={!reportId || isExporting}
            onClick={() => void handleExport("fhir_json", false, status === "preliminary")}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#255C3F] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#1E4B33] disabled:opacity-40"
          >
            <FileJson className="h-3.5 w-3.5" />
            Tải FHIR (.json)
          </button>

          <button
            type="button"
            disabled={!reportId}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE2D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#2A312C] transition hover:bg-[#F2F4F0] disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5 text-[#5D665F]" />
            In phiếu (PDF)
          </button>
        </div>

        {xmlConflictMsg && status === "preliminary" && (
          <div className="flex items-start gap-2 rounded-2xl border border-[#EBD3A4] bg-[#FBF3E2] p-3 text-xs text-[#6E4B14]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B0731A]" />
            <div>
              <p className="font-semibold">Chặn xuất XML4 chính thức (HTTP 409 Conflict)</p>
              <p className="mt-0.5 text-[11px]">{xmlConflictMsg}</p>
            </div>
          </div>
        )}
      </div>

      {/* Permanent Medical Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-[#E8D7B4] bg-[#FAF4E8] p-3 text-[11px] leading-relaxed text-[#6E4B14]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A8711D]" />
        <p>
          <strong>Miễn trừ trách nhiệm y khoa:</strong> Kết quả AI chỉ mang tính hỗ trợ sàng lọc,
          không thay thế chẩn đoán của bác sĩ chẩn đoán hình ảnh. Mọi phiếu{" "}
          <code className="font-mono font-semibold">preliminary</code> bắt buộc được bác sĩ có
          chứng chỉ hành nghề (<code className="font-mono font-semibold">MA_BS_DOC_KQ</code>) xác
          nhận trước khi xuất XML4 chính thức theo Quyết định 130/QĐ-BYT.
        </p>
      </div>

      {/* Syntax Highlighted Export Preview Modal */}
      {previewModal && (
        <ExportPreviewModal
          title={previewModal.title}
          format={previewModal.format}
          content={previewModal.content}
          filename={previewModal.filename}
          contentType={previewModal.contentType}
          statusHeader={previewModal.statusHeader}
          onClose={() => setPreviewModal(null)}
          onDownloaded={(fname) => onSuccess(`Đã tải xuống ${fname}`)}
        />
      )}
    </section>
  );
}
