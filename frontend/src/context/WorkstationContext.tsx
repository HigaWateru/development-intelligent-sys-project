import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { formatVietnameseError } from "../lib/apiClient";
import { formatReportMultiline } from "../lib/formatters";
import {
  INITIAL_PIPELINE,
  markActiveStagesError,
  resetActiveStagesToIdle,
} from "../lib/pipelineState";
import { fetchIcd10Catalog } from "../services/catalogService";
import { streamDiagnose } from "../services/diagnoseService";
import { getReport, reviewReport } from "../services/reportService";
import type {
  AppTab,
  AuditLogEntry,
  DicomMetadata,
  DiseasePrediction,
  MohCatalogResponse,
  MohReportRecord,
  MohServiceInfo,
  PipelineProgress,
  ReportSource,
  ReportStatus,
} from "../types";
import { useToast } from "./ToastContext";

interface WorkstationContextValue {
  // Navigation
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  quickSearchQuery: string;
  handleQuickSearch: (query: string) => void;
  clearQuickSearch: () => void;

  // Catalog
  catalogResponse: MohCatalogResponse | null;
  currentService: MohServiceInfo | undefined;

  // File & Viewer
  selectedFile: File | null;
  previewImageUrl: string | null;
  heatmapUrl: string | null;
  dicomMeta: DicomMetadata | null;
  isHistoryMode: boolean;

  // Administrative & inference inputs
  maLk: string;
  setMaLk: (val: string) => void;
  patientId: string;
  setPatientId: (val: string) => void;
  maDichVu: string;
  setMaDichVu: (val: string) => void;
  includeHeatmap: boolean;
  setIncludeHeatmap: (val: boolean) => void;
  generateReport: boolean;
  setGenerateReport: (val: boolean) => void;
  useGuidedPrompt: boolean;
  setUseGuidedPrompt: (val: boolean) => void;

  // Streaming & metrics
  isStreaming: boolean;
  isVlmStreaming: boolean;
  pipeline: PipelineProgress;
  predictions: DiseasePrediction[];
  stage1LatencyMs: number | null;
  reportTtftMs: number | null;
  reportLatencyMs: number | null;
  totalLatencyMs: number | null;

  // Report & review
  reportId: string | null;
  ngayKq: string | null;
  status: ReportStatus;
  reportSource: ReportSource | null;
  findingsEn: string;
  impressionEn: string;
  findingsVi: string;
  impressionVi: string;
  moTaVi: string;
  setMoTaVi: (val: string) => void;
  ketLuanVi: string;
  setKetLuanVi: (val: string) => void;
  selectedIcd10: string[];
  maBsDocKq: string;
  setMaBsDocKq: (val: string) => void;
  auditLogs: AuditLogEntry[];
  isSavingReview: boolean;

  // Actions
  handleSelectFile: (file: File | null) => void;
  handleResetCase: () => void;
  refreshReportById: (id: string) => Promise<void>;
  handleRunDiagnosis: () => Promise<void>;
  handleCancel: () => void;
  handleFinalize: () => Promise<void>;
  handleOpenHistoryReport: (rec: MohReportRecord) => void;
  handleToggleIcd10OnReport: (code: string) => void;
}

const WorkstationContext = createContext<WorkstationContextValue | null>(null);

export function WorkstationProvider({ children }: { children: ReactNode }) {
  const { pushToast } = useToast();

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
  const [findingsVi, setFindingsVi] = useState("");
  const [impressionVi, setImpressionVi] = useState("");
  const [moTaVi, setMoTaVi] = useState("");
  const [ketLuanVi, setKetLuanVi] = useState("");
  const [selectedIcd10, setSelectedIcd10] = useState<string[]>([]);
  const [maBsDocKq, setMaBsDocKq] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isSavingReview, setIsSavingReview] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const receivedClassificationRef = useRef(false);
  const vlmTimedOutRef = useRef(false);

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
    setFindingsVi("");
    setImpressionVi("");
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

  const clearQuickSearch = useCallback(() => {
    setQuickSearchQuery("");
  }, []);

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
    setFindingsVi("");
    setImpressionVi("");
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
          setFindingsVi(formatReportMultiline(ev.report.findings_vi ?? ""));
          setImpressionVi(formatReportMultiline(ev.report.impression_vi ?? ""));
          setMoTaVi(formatReportMultiline(ev.report.mo_ta_vi));
          setKetLuanVi(formatReportMultiline(ev.report.ket_luan_vi));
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
            `Hoàn tất phân tích phim — đã tạo bản nháp phiếu ${ev.report_id}.`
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
              "Hệ thống gợi ý chi tiết phản hồi chậm, đang tự động chuyển sang báo cáo mẫu tiếng Việt..."
            );
            return;
          }

          setIsVlmStreaming(false);
          setPipeline(markActiveStagesError);
          pushToast("error", formatVietnameseError(ev.code, ev.message));
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setPipeline(markActiveStagesError);
        pushToast(
          "error",
          err instanceof Error ? err.message : "Không thể kết nối tới máy chủ phân tích hình ảnh."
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
    setPipeline(resetActiveStagesToIdle);
    pushToast("warning", "Đã hủy quá trình phân tích hình ảnh.");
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
      setMoTaVi(formatReportMultiline(updated.mo_ta_vi));
      setKetLuanVi(formatReportMultiline(updated.ket_luan_vi));
      setSelectedIcd10(updated.icd10_codes);
      setMaBsDocKq(updated.ma_bs_doc_kq);
      setNgayKq(updated.ngay_kq);
      setAuditLogs(updated.audit_logs);
      pushToast(
        "success",
        updated.status === "final"
          ? `Đã ký xác nhận phiếu ${updated.report_id}. Sẵn sàng in và xuất hồ sơ chính thức.`
          : `Đã lưu nội dung hiệu chỉnh cho phiếu ${updated.report_id}.`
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
    setFindingsVi(formatReportMultiline(rec.findings_vi ?? ""));
    setImpressionVi(formatReportMultiline(rec.impression_vi ?? ""));
    setMoTaVi(formatReportMultiline(rec.mo_ta_vi));
    setKetLuanVi(formatReportMultiline(rec.ket_luan_vi));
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
    if (selectedIcd10.includes(code)) {
      pushToast("warning", `Đã bỏ mã bệnh ${code} khỏi phiếu ${reportId}.`);
      setSelectedIcd10((prev) => prev.filter((c) => c !== code));
      return;
    }
    pushToast("success", `Đã thêm mã bệnh ${code} vào phiếu ${reportId}.`);
    setSelectedIcd10((prev) => [...prev, code]);
  };

  const currentService = (catalogResponse?.services ?? []).find(
    (s) => s.ma_dich_vu === maDichVu
  );

  return (
    <WorkstationContext.Provider
      value={{
        activeTab,
        setActiveTab,
        quickSearchQuery,
        handleQuickSearch,
        clearQuickSearch,
        catalogResponse,
        currentService,
        selectedFile,
        previewImageUrl,
        heatmapUrl,
        dicomMeta,
        isHistoryMode,
        maLk,
        setMaLk,
        patientId,
        setPatientId,
        maDichVu,
        setMaDichVu,
        includeHeatmap,
        setIncludeHeatmap,
        generateReport,
        setGenerateReport,
        useGuidedPrompt,
        setUseGuidedPrompt,
        isStreaming,
        isVlmStreaming,
        pipeline,
        predictions,
        stage1LatencyMs,
        reportTtftMs,
        reportLatencyMs,
        totalLatencyMs,
        reportId,
        ngayKq,
        status,
        reportSource,
        findingsEn,
        impressionEn,
        findingsVi,
        impressionVi,
        moTaVi,
        setMoTaVi,
        ketLuanVi,
        setKetLuanVi,
        selectedIcd10,
        maBsDocKq,
        setMaBsDocKq,
        auditLogs,
        isSavingReview,
        handleSelectFile,
        handleResetCase,
        refreshReportById,
        handleRunDiagnosis,
        handleCancel,
        handleFinalize,
        handleOpenHistoryReport,
        handleToggleIcd10OnReport,
      }}
    >
      {children}
    </WorkstationContext.Provider>
  );
}

export function useWorkstation(): WorkstationContextValue {
  const ctx = useContext(WorkstationContext);
  if (!ctx) {
    throw new Error("useWorkstation must be used within WorkstationProvider");
  }
  return ctx;
}
