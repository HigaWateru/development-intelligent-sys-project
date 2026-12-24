import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, CheckCircle2, Copy, ShieldAlert, UserCheck } from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { downloadBlobFile } from "../../lib/formatters";
import { exportReport } from "../../services/reportService";
import type { AuditLogEntry, ReportSource, ReportStatus } from "../../types";
import { AuditTrailTimeline } from "./AuditTrailTimeline";
import { ExportActionsBar } from "./ExportActionsBar";
import { ExportPreviewModal } from "./ExportPreviewModal";
import { VlmInsightsCard } from "./VlmInsightsCard";

interface DoctorReviewPanelProps {
  reportId: string | null;
  status: ReportStatus;
  reportSource: ReportSource | null;
  isVlmStreaming: boolean;
  findingsEn: string;
  impressionEn: string;
  findingsVi: string;
  impressionVi: string;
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

function useAutoResizeTextarea(value: string, minHeightPx = 88) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const lastWidthRef = useRef<number>(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const resize = () => {
      el.style.minHeight = "0px";
      el.style.height = "auto";
      const targetHeight = Math.max(el.scrollHeight, minHeightPx);
      el.style.minHeight = `${targetHeight}px`;
      el.style.height = "auto";
    };

    lastWidthRef.current = el.clientWidth;
    resize();

    const observer = new ResizeObserver(() => {
      if (!ref.current) return;
      const nextWidth = ref.current.clientWidth;
      if (nextWidth !== lastWidthRef.current) {
        lastWidthRef.current = nextWidth;
        resize();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, minHeightPx]);

  return ref;
}

export function DoctorReviewPanel({
  reportId,
  status,
  reportSource,
  isVlmStreaming,
  findingsEn,
  impressionEn,
  findingsVi,
  impressionVi,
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
  const [copiedId, setCopiedId] = useState(false);
  const [xmlConflictMsg, setXmlConflictMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const moTaRef = useAutoResizeTextarea(moTaVi, 92);
  const ketLuanRef = useAutoResizeTextarea(ketLuanVi, 92);

  const { moTaFlex, ketLuanFlex } = useMemo(() => {
    const descLen = moTaVi.trim().length;
    const conclLen = ketLuanVi.trim().length;
    if (descLen === 0 && conclLen === 0) {
      return { moTaFlex: 0.5, ketLuanFlex: 0.5 };
    }
    const rawRatio = descLen / (descLen + conclLen);
    const clampedDesc = Math.min(0.72, Math.max(0.28, rawRatio));
    return {
      moTaFlex: Number(clampedDesc.toFixed(4)),
      ketLuanFlex: Number((1 - clampedDesc).toFixed(4)),
    };
  }, [moTaVi, ketLuanVi]);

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
        "Vui lòng nhập mã chứng chỉ hành nghề bác sĩ (VD: 012345/BYT-CCHN) trước khi ký xác nhận."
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
                ? "Xem trước Hồ sơ XML Bản nháp (QĐ 130/QĐ-BYT)"
                : "Xem trước Hồ sơ XML Chính thức (QĐ 130/QĐ-BYT)"
              : "Xem trước Hồ sơ liên thông HL7 FHIR R4",
          format,
          content: result.content,
          filename: result.filename,
          contentType: result.contentType,
          statusHeader: result.statusHeader,
        });
      } else {
        downloadBlobFile(result.content, result.contentType, result.filename);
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
          label: "Đã ký xác nhận",
          cls: "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC]",
        }
      : status === "amended"
        ? {
            label: "Đã hiệu chỉnh",
            cls: "bg-[#E5E8E2] text-[#181C19] ring-[#C9CFC6]",
          }
        : {
            label: "Chờ bác sĩ duyệt",
            cls: "bg-[#FBF3E2] text-[#8C5811] ring-[#EBD3A4]",
          };

  const sourceMeta =
    reportSource === "vlm"
      ? { label: "Gợi ý AI", cls: "bg-[#DCE9D5] text-[#1E3624] ring-[#C2D8B8]" }
      : reportSource === "disabled"
        ? { label: "Nhập thủ công", cls: "bg-[#F2F4F0] text-[#5D665F] ring-[#DDE2D9]" }
        : reportSource === "template_fallback"
          ? { label: "Mẫu chuẩn tiếng Việt", cls: "bg-[#EBF0EE] text-[#354E45] ring-[#CDD8D3]" }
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
            <p className="text-[11px] text-[#6E7770]">
              Bác sĩ kiểm tra, hiệu chỉnh và ký xác nhận kết quả
            </p>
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
          Chế độ gợi ý báo cáo tự động đang tắt. Bác sĩ vui lòng nhập trực tiếp nội dung Mô tả
          hình ảnh và Kết luận bên dưới để ký xác nhận.
        </div>
      )}

      {/* Botanical Sage AI Insights Panel */}
      <VlmInsightsCard
        isVlmStreaming={isVlmStreaming}
        findingsEn={findingsEn}
        impressionEn={impressionEn}
        findingsVi={findingsVi}
        impressionVi={impressionVi}
      />

      {/* Physician Review Form */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-stretch">
          <div
            style={{ "--box-flex": moTaFlex } as CSSProperties}
            className="flex w-full min-w-0 flex-col transition-[flex-grow] duration-200 md:w-auto md:[flex:var(--box-flex)_1_0%]"
          >
            <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
              Mô tả hình ảnh
              <span className="ml-1 text-[#C23B3B]">*</span>
            </label>
            <textarea
              ref={moTaRef}
              rows={3}
              value={moTaVi}
              onChange={(e) => onMoTaViChange(e.target.value)}
              placeholder="Nhập hoặc hiệu chỉnh mô tả tổn thương X-quang ngực..."
              className="w-full flex-1 resize-none overflow-hidden rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
            />
          </div>

          <div
            style={{ "--box-flex": ketLuanFlex } as CSSProperties}
            className="flex w-full min-w-0 flex-col transition-[flex-grow] duration-200 md:w-auto md:[flex:var(--box-flex)_1_0%]"
          >
            <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
              Kết luận chẩn đoán
              <span className="ml-1 text-[#C23B3B]">*</span>
            </label>
            <textarea
              ref={ketLuanRef}
              rows={3}
              value={ketLuanVi}
              onChange={(e) => onKetLuanViChange(e.target.value)}
              placeholder="Nhập hoặc hiệu chỉnh kết luận chẩn đoán hình ảnh..."
              className="w-full flex-1 resize-none overflow-hidden rounded-2xl border border-[#DDE2D9] bg-[#F6F7F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#181C19] placeholder:text-[#8C958E] focus:border-[#5D7A63] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#DCE9D5]"
            />
          </div>
        </div>

        {/* Physician CCHN & Sign-off */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <label className="mb-1 block text-xs font-semibold text-[#3C453E]">
              Mã chứng chỉ hành nghề bác sĩ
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
                  ? "Ký xác nhận kết quả"
                  : "Lưu hiệu chỉnh kết quả"}
            </button>
          </div>
        </div>
      </div>

      {/* Audit Trail Timeline */}
      {reportId && <AuditTrailTimeline auditLogs={auditLogs} />}

      {/* Export MOH Standards Bar */}
      <ExportActionsBar
        reportId={reportId}
        status={status}
        isExporting={isExporting}
        xmlConflictMsg={xmlConflictMsg}
        onExport={(format, previewOnly, allowPreliminary) => {
          void handleExport(format, previewOnly, allowPreliminary);
        }}
      />

      {/* Permanent Medical Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-[#E8D7B4] bg-[#FAF4E8] p-3 text-[11px] leading-relaxed text-[#6E4B14]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A8711D]" />
        <p>
          <strong>Lưu ý chuyên môn:</strong> Kết quả AI chỉ mang tính hỗ trợ sàng lọc, không thay
          thế chẩn đoán của bác sĩ chẩn đoán hình ảnh. Mọi phiếu bản nháp bắt buộc phải được bác sĩ
          có chứng chỉ hành nghề kiểm tra và ký xác nhận trước khi xuất hồ sơ chính thức theo quy
          định Bộ Y tế.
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
