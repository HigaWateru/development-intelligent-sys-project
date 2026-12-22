import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, X, XCircle } from "lucide-react";
import {
  fetchIcd10Catalog,
  formatVietnameseError,
  getReport,
  reviewReport,
  streamDiagnose,
} from "./api/client";
import { DoctorReviewPanel } from "./components/DoctorReviewPanel";
import { Header } from "./components/Header";
import { Icd10CatalogPage } from "./components/Icd10CatalogPage";
import { PredictionPanel } from "./components/PredictionPanel";
import { PrintableReport } from "./components/PrintableReport";
import { ReportHistoryPanel } from "./components/ReportHistoryPanel";
import { Sidebar, type AppTab } from "./components/Sidebar";
import { UploadMetadataForm } from "./components/UploadMetadataForm";
import { XrayCanvasViewer } from "./components/XrayCanvasViewer";
import type {
  AuditLogEntry,
  DicomMetadata,
  DiseasePrediction,
  MohCatalogResponse,
  MohReportRecord,
  PipelineProgress,
  ReportSource,
  ReportStatus,
} from "./types/api";

interface ToastMessage {
  id: number;
  kind: "success" | "warning" | "error";
  text: string;
}

const INITIAL_PIPELINE: PipelineProgress = {
  stage0: "idle",
  stage1: "idle",
  stage2: "idle",
  stage3: "idle",
};

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("diagnose");
  const [quickSearchQuery, setQuickSearchQuery] = useState("");

  const [catalogResponse, setCatalogResponse] = useState<MohCatalogResponse | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [heatmapUrl, setHeatmapUrl] = useState<string | null>(null);
  const [dicomMeta, setDicomMeta] = useState<DicomMetadata | null>(null);
  const [isHistoryMode, setIsHistoryMode] = useState(false);

  const [maLk, setMaLk] = useState("");
  const [patientId, setPatientId] = useState("");
  const [maDichVu, setMaDichVu] = useState("18.0012.0123");
  const [includeHeatmap, setIncludeHeatmap] = useState(true);
  const [generateReport, setGenerateReport] = useState(true);
  const [useGuidedPrompt, setUseGuidedPrompt] = useState(true);

  const [isStreaming, setIsStreaming] = useState(false);
  const [isVlmStreaming, setIsVlmStreaming] = useState(false);
  const [pipeline, setPipeline] = useState<PipelineProgress>(INITIAL_PIPELINE);

  const [predictions, setPredictions] = useState<DiseasePrediction[]>([]);
  const [stage1LatencyMs, setStage1LatencyMs] = useState<number | null>(null);
  const [reportTtftMs, setReportTtftMs] = useState<number | null>(null);
  const [reportLatencyMs, setReportLatencyMs] = useState<number | null>(null);
  const [totalLatencyMs, setTotalLatencyMs] = useState<number | null>(null);

  const [reportId, setReportId] = useState<string | null>(null);
  const [ngayKq, setNgayKq] = useState<string | null>(null);
  const [status, setStatus] = useState<ReportStatus>("preliminary");
  const [reportSource, setReportSource] = useState<ReportSource | null>(null);
  const [findingsEn, setFindingsEn] = useState("");
  const [impressionEn, setImpressionEn] = useState("");
  const [moTaVi, setMoTaVi] = useState("");
  const [ketLuanVi, setKetLuanVi] = useState("");
  const [selectedIcd10, setSelectedIcd10] = useState<string[]>([]);
  const [maBsDocKq, setMaBsDocKq] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isSavingReview, setIsSavingReview] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const receivedClassificationRef = useRef(false);
  const vlmTimedOutRef = useRef(false);

  const pushToast = useCallback((kind: ToastMessage["kind"], text: string) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, kind === "error" ? 7000 : 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Load MOH ICD-10 catalog on startup
  useEffect(() => {
    const loadCatalog = async () => {
      try {
        const data = await fetchIcd10Catalog();
        setCatalogResponse(data);
        setMaDichVu(data.default_service.ma_dich_vu);
      } catch (err) {
        pushToast(
          "warning",
          err instanceof Error
            ? `Không thể tải danh mục BYT: ${err.message}`
            : "Không thể tải danh mục ICD-10 Bộ Y tế."
        );
      }
    };
    void loadCatalog();

    return () => {
      abortRef.current?.abort();
    };
  }, [pushToast]);

  const clearClinicalResults = () => {
    setHeatmapUrl(null);
    setDicomMeta(null);
    setPredictions([]);
    setStage1LatencyMs(null);
    setReportTtftMs(null);
    setReportLatencyMs(null);
    setTotalLatencyMs(null);
    setReportId(null);
    setNgayKq(null);
    setStatus("preliminary");
    setReportSource(null);
    setFindingsEn("");
    setImpressionEn("");
    setMoTaVi("");
    setKetLuanVi("");
    setSelectedIcd10([]);
    setAuditLogs([]);
    setPipeline(INITIAL_PIPELINE);
    setIsHistoryMode(false);
    setIsVlmStreaming(false);
  };

  const handleSelectFile = (file: File | null) => {
    abortRef.current?.abort();
    setSelectedFile(file);
    clearClinicalResults();

    if (!file) {
      setPreviewImageUrl(null);
      return;
    }

    // Browsers cannot render .dcm natively; backend returns preview_image_base64 via SSE metadata
    if (file.name.toLowerCase().endsWith(".dcm")) {
      setPreviewImageUrl(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => setPreviewImageUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleResetCase = () => {
    abortRef.current?.abort();
    setSelectedFile(null);
    setPreviewImageUrl(null);
    setMaLk("");
    setPatientId("");
    setMaBsDocKq("");
    clearClinicalResults();
    if (catalogResponse?.default_service.ma_dich_vu) {
      setMaDichVu(catalogResponse.default_service.ma_dich_vu);
    }
  };

  const handleQuickSearch = (query: string) => {
    setQuickSearchQuery(query);
    setActiveTab("history");
  };

  const refreshReportById = useCallback(async (id: string) => {
    try {
      const full = await getReport(id);
      setAuditLogs(full.audit_logs);
      setNgayKq(full.ngay_kq);
      setStatus(full.status);
    } catch {
      // Non-blocking audit trail refresh
    }
  }, []);

  const handleRunDiagnosis = async () => {
    if (!selectedFile) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    receivedClassificationRef.current = false;
    vlmTimedOutRef.current = false;

    setIsStreaming(true);
    setIsVlmStreaming(false);
    setIsHistoryMode(false);
    setFindingsEn("");
    setImpressionEn("");
    setMoTaVi("");
    setKetLuanVi("");
    setPredictions([]);
    setHeatmapUrl(null);
    setReportId(null);
    setNgayKq(null);
    setReportSource(null);
    setReportTtftMs(null);
    setReportLatencyMs(null);
    setTotalLatencyMs(null);
    setStage1LatencyMs(null);
    setSelectedIcd10([]);
    setAuditLogs([]);
    setPipeline({
      stage0: "active",
      stage1: "idle",
      stage2: "idle",
      stage3: "idle",
    });

    try {
      await streamDiagnose({
        file: selectedFile,
        maLk: maLk.trim() || undefined,
        patientId: patientId.trim() || undefined,
        maDichVu,
        includeHeatmap,
        generateReport,
        useGuidedPrompt: generateReport ? useGuidedPrompt : false,
        signal: controller.signal,
        onMetadata: (ev) => {
          setReportId(ev.report_id);
          setStatus(ev.status);
          setDicomMeta(ev.dicom_metadata);
          if (ev.dicom_metadata.preview_image_base64) {
            setPreviewImageUrl(ev.dicom_metadata.preview_image_base64);
          }
          if (ev.dicom_metadata.patient_id && !patientId.trim()) {
            setPatientId(ev.dicom_metadata.patient_id);
          }
          setPipeline({
            stage0: "done",
            stage1: "active",
            stage2: "idle",
            stage3: "idle",
          });
        },
        onClassification: (ev) => {
          receivedClassificationRef.current = true;
          setPredictions(ev.predictions);
          setHeatmapUrl(ev.heatmap_base64);
          setSelectedIcd10(ev.icd10_codes);
          setStage1LatencyMs(ev.latency_ms);
          setPipeline({
            stage0: "done",
            stage1: "done",
            stage2: generateReport ? "active" : "done",
            stage3: "idle",
          });
        },
        onToken: (ev) => {
          setIsVlmStreaming(true);
          if (ev.section === "findings") {
            setFindingsEn((prev) => prev + ev.token);
          } else {
            setImpressionEn((prev) => prev + ev.token);
          }
        },
        onComplete: (ev) => {
          setIsVlmStreaming(false);
          setReportId(ev.report_id);
          setStatus(ev.status);
          setReportSource(ev.report.source);
          setFindingsEn(ev.report.findings_en);
          setImpressionEn(ev.report.impression_en);
          setMoTaVi(ev.report.mo_ta_vi);
          setKetLuanVi(ev.report.ket_luan_vi);
          setSelectedIcd10(ev.icd10_codes);
          setReportTtftMs(ev.report.ttft_ms);
          setReportLatencyMs(ev.report.latency_ms);
          setTotalLatencyMs(ev.total_latency_ms);
          setPipeline({
            stage0: "done",
            stage1: "done",
            stage2: vlmTimedOutRef.current ? "warn" : "done",
            stage3: "done",
          });
          void refreshReportById(ev.report_id);
          pushToast(
            "success",
            `Hoàn tất phân tích (${Math.round(ev.total_latency_ms)} ms) — bản nháp ${ev.report_id}.`
          );
        },
        onError: (ev) => {
          // Non-fatal edge case: VLM timeout after classification; backend still falls back and emits report_complete
          if (ev.code === "INFERENCE_TIMEOUT" && receivedClassificationRef.current) {
            vlmTimedOutRef.current = true;
            setIsVlmStreaming(false);
            setPipeline((prev) => ({ ...prev, stage2: "warn" }));
            pushToast(
              "warning",
              "VLM quá thời gian suy luận (timeout). Hệ thống đang tự chuyển sang báo cáo mẫu tiếng Việt..."
            );
            return;
          }

          setIsVlmStreaming(false);
          setPipeline((prev) => ({
            stage0: prev.stage0 === "active" ? "error" : prev.stage0,
            stage1: prev.stage1 === "active" ? "error" : prev.stage1,
            stage2: prev.stage2 === "active" ? "error" : prev.stage2,
            stage3: prev.stage3 === "active" ? "error" : prev.stage3,
          }));
          pushToast("error", formatVietnameseError(ev.code, ev.message));
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setPipeline((prev) => ({
          stage0: prev.stage0 === "active" ? "error" : prev.stage0,
          stage1: prev.stage1 === "active" ? "error" : prev.stage1,
          stage2: prev.stage2 === "active" ? "error" : prev.stage2,
          stage3: prev.stage3 === "active" ? "error" : prev.stage3,
        }));
        pushToast(
          "error",
          err instanceof Error ? err.message : "Không thể kết nối luồng chẩn đoán SSE."
        );
      }
    } finally {
      setIsStreaming(false);
      setIsVlmStreaming(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setIsVlmStreaming(false);
    setPipeline((prev) => ({
      stage0: prev.stage0 === "active" ? "idle" : prev.stage0,
      stage1: prev.stage1 === "active" ? "idle" : prev.stage1,
      stage2: prev.stage2 === "active" ? "idle" : prev.stage2,
      stage3: prev.stage3 === "active" ? "idle" : prev.stage3,
    }));
    pushToast("warning", "Đã hủy phân tích và gửi tín hiệu dừng tới Backend.");
  };

  const handleFinalize = async () => {
    if (!reportId) return;
    setIsSavingReview(true);
    try {
      const nextStatus = status === "preliminary" ? "final" : "amended";
      const updated = await reviewReport(reportId, {
        mo_ta_vi: moTaVi,
        ket_luan_vi: ketLuanVi,
        icd10_codes: selectedIcd10,
        ma_bs_doc_kq: maBsDocKq,
        status: nextStatus,
      });
      setStatus(updated.status);
      setMoTaVi(updated.mo_ta_vi);
      setKetLuanVi(updated.ket_luan_vi);
      setSelectedIcd10(updated.icd10_codes);
      setMaBsDocKq(updated.ma_bs_doc_kq);
      setNgayKq(updated.ngay_kq);
      setAuditLogs(updated.audit_logs);
      pushToast(
        "success",
        updated.status === "final"
          ? `Đã ký xác nhận phiếu ${updated.report_id} (final). Sẵn sàng xuất XML4 chính thức.`
          : `Đã lưu hiệu chỉnh phiếu ${updated.report_id} (amended).`
      );
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Cập nhật duyệt bác sĩ thất bại.");
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleOpenHistoryReport = (rec: MohReportRecord) => {
    abortRef.current?.abort();
    setActiveTab("diagnose");
    setSelectedFile(null);
    setIsHistoryMode(true);
    setReportId(rec.report_id);
    setNgayKq(rec.ngay_kq);
    setStatus(rec.status);
    setReportSource(rec.report_source);
    setMaLk(rec.ma_lk);
    setPatientId(rec.dicom_metadata.patient_id ?? "");
    setMaDichVu(rec.ma_dich_vu);
    setDicomMeta(rec.dicom_metadata);
    setPreviewImageUrl(rec.dicom_metadata.preview_image_base64);
    setHeatmapUrl(rec.heatmap_base64);
    setPredictions(rec.predictions);
    setStage1LatencyMs(rec.stage1_latency_ms);
    setReportTtftMs(null);
    setReportLatencyMs(null);
    setTotalLatencyMs(rec.total_latency_ms);
    setFindingsEn(rec.findings_en);
    setImpressionEn(rec.impression_en);
    setMoTaVi(rec.mo_ta_vi);
    setKetLuanVi(rec.ket_luan_vi);
    setSelectedIcd10(rec.icd10_codes);
    setMaBsDocKq(rec.ma_bs_doc_kq);
    setAuditLogs(rec.audit_logs);
    setPipeline({
      stage0: "done",
      stage1: "done",
      stage2: "done",
      stage3: "done",
    });
  };

  const handleToggleIcd10OnReport = (code: string) => {
    if (!reportId) return;
    setSelectedIcd10((prev) => {
      if (prev.includes(code)) {
        pushToast("warning", `Đã bỏ mã bệnh ${code} khỏi phiếu ${reportId}.`);
        return prev.filter((c) => c !== code);
      }
      pushToast("success", `Đã thêm mã bệnh ${code} vào phiếu ${reportId}.`);
      return [...prev, code];
    });
  };

  const currentService = (catalogResponse?.services ?? []).find(
    (s) => s.ma_dich_vu === maDichVu
  );

  return (
    <div className="min-h-screen bg-[#ECEEE9] p-2.5 sm:p-4 lg:p-5">
      {/* Elevated Soft-Stone Bento App Shell */}
      <div className="mx-auto max-w-[1620px] rounded-[28px] border border-white/80 bg-[#F2F4F0]/90 p-3.5 shadow-[0_12px_42px_rgba(20,28,22,0.06)] sm:p-5 lg:flex lg:gap-5">
        <Sidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onNewCase={handleResetCase}
        />

        {/* Right Main Content Stage */}
        <div className="min-w-0 flex-1">
          <Header activeTab={activeTab} onQuickSearch={handleQuickSearch} />

          <main className="no-print">
            {activeTab === "history" ? (
              <ReportHistoryPanel
                quickSearch={quickSearchQuery}
                onQuickSearchConsumed={() => setQuickSearchQuery("")}
                onOpenReport={handleOpenHistoryReport}
                onError={(msg) => pushToast("error", msg)}
              />
            ) : activeTab === "icd10" ? (
              <Icd10CatalogPage
                catalogResponse={catalogResponse}
                activeReportId={reportId}
                selectedIcd10={selectedIcd10}
                onToggleIcd10OnReport={handleToggleIcd10OnReport}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Left Column: Dark Obsidian PACS Viewer + Upload/Metadata Form */}
                <div className="flex flex-col gap-4 xl:col-span-5">
                  <XrayCanvasViewer
                    selectedFile={selectedFile}
                    onSelectFile={handleSelectFile}
                    onValidationError={(msg) => pushToast("error", msg)}
                    previewImageUrl={previewImageUrl}
                    heatmapUrl={heatmapUrl}
                    dicomMeta={dicomMeta}
                    isStreaming={isStreaming}
                    isHistoryMode={isHistoryMode}
                  />
                  <UploadMetadataForm
                    selectedFile={selectedFile}
                    services={catalogResponse?.services ?? []}
                    maLk={maLk}
                    onMaLkChange={setMaLk}
                    patientId={patientId}
                    onPatientIdChange={setPatientId}
                    maDichVu={maDichVu}
                    onMaDichVuChange={setMaDichVu}
                    includeHeatmap={includeHeatmap}
                    onIncludeHeatmapChange={setIncludeHeatmap}
                    generateReport={generateReport}
                    onGenerateReportChange={setGenerateReport}
                    useGuidedPrompt={useGuidedPrompt}
                    onUseGuidedPromptChange={setUseGuidedPrompt}
                    isStreaming={isStreaming}
                    pipeline={pipeline}
                    totalLatencyMs={totalLatencyMs}
                    onRunDiagnosis={() => void handleRunDiagnosis()}
                    onCancelDiagnosis={handleCancel}
                    onResetCase={handleResetCase}
                  />
                </div>

                {/* Right Column: Predictions + Botanical Sage AI Report / Review / Export */}
                <div className="flex flex-col gap-4 xl:col-span-7">
                  <PredictionPanel
                    predictions={predictions}
                    stage1LatencyMs={stage1LatencyMs}
                  />
                  <DoctorReviewPanel
                    reportId={reportId}
                    status={status}
                    reportSource={reportSource}
                    isVlmStreaming={isVlmStreaming}
                    reportTtftMs={reportTtftMs}
                    reportLatencyMs={reportLatencyMs}
                    findingsEn={findingsEn}
                    impressionEn={impressionEn}
                    moTaVi={moTaVi}
                    onMoTaViChange={setMoTaVi}
                    ketLuanVi={ketLuanVi}
                    onKetLuanViChange={setKetLuanVi}
                    maBsDocKq={maBsDocKq}
                    onMaBsDocKqChange={setMaBsDocKq}
                    auditLogs={auditLogs}
                    isSavingReview={isSavingReview}
                    onFinalize={() => void handleFinalize()}
                    onRefreshReport={() => {
                      if (reportId) void refreshReportById(reportId);
                    }}
                    onError={(msg) => pushToast("error", msg)}
                    onSuccess={(msg) => pushToast("success", msg)}
                  />
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Bottom-Right Floating Toast Stack (never overlaps top nav/header) */}
      {toasts.length > 0 && (
        <div className="no-print pointer-events-none fixed right-4 bottom-4 z-40 flex w-full max-w-sm flex-col gap-2 px-2 sm:right-6 sm:bottom-6">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl px-4 py-3 text-xs font-medium shadow-[0_8px_24px_rgba(20,28,22,0.12)] ring-1 backdrop-blur ${
                t.kind === "error"
                  ? "bg-[#FDF5F5]/95 text-[#A12828] ring-[#F2C6C6]"
                  : t.kind === "warning"
                    ? "bg-[#FBF3E2]/95 text-[#6E4B14] ring-[#EBD3A4]"
                    : "bg-[#181C19]/95 text-[#EEF1ED] ring-[#2D362F]"
              }`}
            >
              {t.kind === "error" && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C23B3B]" />}
              {t.kind === "warning" && (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C48224]" />
              )}
              {t.kind === "success" && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#A8CFA3]" />
              )}
              <span className="flex-1 leading-relaxed">{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="shrink-0 rounded-full p-0.5 opacity-65 hover:opacity-100"
                aria-label="Đóng thông báo"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Printable Official Result Sheet (hidden on screen, visible on window.print) */}
      <PrintableReport
        reportId={reportId}
        status={status}
        maLk={maLk}
        patientId={patientId}
        service={currentService}
        ngayKq={ngayKq}
        dicomMeta={dicomMeta}
        previewImageUrl={previewImageUrl}
        heatmapUrl={heatmapUrl}
        moTaVi={moTaVi}
        ketLuanVi={ketLuanVi}
        selectedIcd10={selectedIcd10}
        maBsDocKq={maBsDocKq}
      />
    </div>
  );
}

export default App;
