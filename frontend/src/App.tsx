import { useEffect, useRef, useState } from "react";
import { fetchIcd10Catalog, fetchReady, reviewReport, streamDiagnose } from "./api/client";
import { DoctorReviewPanel } from "./components/DoctorReviewPanel";
import { Header } from "./components/Header";
import { ImageCanvasViewer } from "./components/ImageCanvasViewer";
import { PredictionPanel } from "./components/PredictionPanel";
import { ReportHistoryPanel } from "./components/ReportHistoryPanel";
import type {
  CatalogEntry,
  DicomMetadata,
  DiseasePrediction,
  MohReportRecord,
  MohServiceInfo,
  ReadyResponse,
  ReportSource,
  ReportStatus,
} from "./types/api";

export function App() {
  const [activeTab, setActiveTab] = useState<"diagnose" | "history">("diagnose");
  const [ready, setReady] = useState<ReadyResponse | null>(null);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [services, setServices] = useState<MohServiceInfo[]>([]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [heatmapUrl, setHeatmapUrl] = useState<string | null>(null);
  const [dicomMeta, setDicomMeta] = useState<DicomMetadata | null>(null);

  const [maLk, setMaLk] = useState("");
  const [patientId, setPatientId] = useState("");
  const [maDichVu, setMaDichVu] = useState("18.0012.0123");

  const [isStreaming, setIsStreaming] = useState(false);
  const [predictions, setPredictions] = useState<DiseasePrediction[]>([]);
  const [stage1LatencyMs, setStage1LatencyMs] = useState<number | null>(null);

  const [reportId, setReportId] = useState<string | null>(null);
  const [status, setStatus] = useState<ReportStatus>("preliminary");
  const [reportSource, setReportSource] = useState<ReportSource | null>(null);
  const [findingsEn, setFindingsEn] = useState("");
  const [impressionEn, setImpressionEn] = useState("");
  const [moTaVi, setMoTaVi] = useState("");
  const [ketLuanVi, setKetLuanVi] = useState("");
  const [selectedIcd10, setSelectedIcd10] = useState<string[]>([]);
  const [maBsDocKq, setMaBsDocKq] = useState("");
  const [isSavingReview, setIsSavingReview] = useState(false);

  const [toast, setToast] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const loadInitial = async () => {
      try {
        const [readyData, catalogData] = await Promise.all([fetchReady(), fetchIcd10Catalog()]);
        setReady(readyData);
        setCatalog(catalogData.pathologies);
        setServices(catalogData.services);
        setMaDichVu(catalogData.default_service.ma_dich_vu);
      } catch {
        setReady(null);
      }
    };
    void loadInitial();
  }, []);

  const showToast = (kind: "error" | "success", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 5000);
  };

  const handleSelectFile = (file: File | null) => {
    setSelectedFile(file);
    setHeatmapUrl(null);
    setPredictions([]);
    setStage1LatencyMs(null);
    setReportId(null);
    setStatus("preliminary");
    setReportSource(null);
    setFindingsEn("");
    setImpressionEn("");
    setMoTaVi("");
    setKetLuanVi("");
    setSelectedIcd10([]);
    setDicomMeta(null);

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

  const handleRunDiagnosis = async () => {
    if (!selectedFile) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsStreaming(true);
    setFindingsEn("");
    setImpressionEn("");
    setMoTaVi("");
    setKetLuanVi("");
    setPredictions([]);
    setHeatmapUrl(null);

    try {
      await streamDiagnose({
        file: selectedFile,
        maLk: maLk.trim() || undefined,
        patientId: patientId.trim() || undefined,
        maDichVu,
        includeHeatmap: true,
        generateReport: true,
        useGuidedPrompt: true,
        signal: controller.signal,
        onMetadata: (ev) => {
          setReportId(ev.report_id);
          setStatus(ev.status);
          setDicomMeta(ev.dicom_metadata);
          if (ev.dicom_metadata.preview_image_base64) {
            setPreviewImageUrl(ev.dicom_metadata.preview_image_base64);
          }
          if (ev.dicom_metadata.patient_id && !patientId) {
            setPatientId(ev.dicom_metadata.patient_id);
          }
        },
        onClassification: (ev) => {
          setPredictions(ev.predictions);
          setHeatmapUrl(ev.heatmap_base64);
          setSelectedIcd10(ev.icd10_codes);
          setStage1LatencyMs(ev.latency_ms);
        },
        onToken: (ev) => {
          if (ev.section === "findings") {
            setFindingsEn((prev) => prev + ev.token);
          } else {
            setImpressionEn((prev) => prev + ev.token);
          }
        },
        onComplete: (ev) => {
          setReportId(ev.report_id);
          setStatus(ev.status);
          setReportSource(ev.report.source);
          setFindingsEn(ev.report.findings_en);
          setImpressionEn(ev.report.impression_en);
          setMoTaVi(ev.report.mo_ta_vi);
          setKetLuanVi(ev.report.ket_luan_vi);
          setSelectedIcd10(ev.icd10_codes);
          showToast(
            "success",
            `Hoàn tất chẩn đoán (${Math.round(ev.total_latency_ms)} ms) — bản nháp ${ev.report_id}.`
          );
        },
        onError: (ev) => {
          showToast("error", `${ev.code}: ${ev.message}`);
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        showToast("error", err instanceof Error ? err.message : "Chẩn đoán thất bại.");
      }
    } finally {
      setIsStreaming(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    showToast("success", "Đã hủy luồng chẩn đoán.");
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
      showToast("success", `Đã lưu và chuyển trạng thái phiếu sang "${updated.status}".`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Cập nhật duyệt thất bại.");
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleOpenHistoryReport = (rec: MohReportRecord) => {
    setActiveTab("diagnose");
    setReportId(rec.report_id);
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
    setFindingsEn(rec.findings_en);
    setImpressionEn(rec.impression_en);
    setMoTaVi(rec.mo_ta_vi);
    setKetLuanVi(rec.ket_luan_vi);
    setSelectedIcd10(rec.icd10_codes);
    setMaBsDocKq(rec.ma_bs_doc_kq);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Header ready={ready} activeTab={activeTab} onTabChange={setActiveTab} />

      {toast && (
        <div className="mx-auto mt-3 max-w-[1440px] px-4 sm:px-6">
          <div
            className={`rounded-xl px-4 py-2.5 text-sm font-medium shadow-sm ${
              toast.kind === "error"
                ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1440px] p-4 sm:p-6">
        {activeTab === "history" ? (
          <ReportHistoryPanel onOpenReport={handleOpenHistoryReport} />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <ImageCanvasViewer
                selectedFile={selectedFile}
                onSelectFile={handleSelectFile}
                previewImageUrl={previewImageUrl}
                heatmapUrl={heatmapUrl}
                dicomMeta={dicomMeta}
                services={services}
                maLk={maLk}
                onMaLkChange={setMaLk}
                patientId={patientId}
                onPatientIdChange={setPatientId}
                maDichVu={maDichVu}
                onMaDichVuChange={setMaDichVu}
                isStreaming={isStreaming}
                onRunDiagnosis={() => void handleRunDiagnosis()}
                onCancelDiagnosis={handleCancel}
              />
            </div>

            <div className="flex flex-col gap-5 lg:col-span-7">
              <PredictionPanel predictions={predictions} stage1LatencyMs={stage1LatencyMs} />
              <DoctorReviewPanel
                reportId={reportId}
                status={status}
                reportSource={reportSource}
                findingsEn={findingsEn}
                impressionEn={impressionEn}
                moTaVi={moTaVi}
                onMoTaViChange={setMoTaVi}
                ketLuanVi={ketLuanVi}
                onKetLuanViChange={setKetLuanVi}
                selectedIcd10={selectedIcd10}
                onSelectedIcd10Change={setSelectedIcd10}
                maBsDocKq={maBsDocKq}
                onMaBsDocKqChange={setMaBsDocKq}
                catalog={catalog}
                isSavingReview={isSavingReview}
                onFinalize={() => void handleFinalize()}
                onError={(msg) => showToast("error", msg)}
                onSuccess={(msg) => showToast("success", msg)}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
