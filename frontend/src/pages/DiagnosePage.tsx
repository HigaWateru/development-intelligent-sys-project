import { PredictionPanel } from "../components/diagnosis/PredictionPanel";
import { UploadMetadataForm } from "../components/diagnosis/UploadMetadataForm";
import { DoctorReviewPanel } from "../components/review/DoctorReviewPanel";
import { XrayCanvasViewer } from "../components/viewer/XrayCanvasViewer";
import { useToast } from "../context/ToastContext";
import { useWorkstation } from "../context/WorkstationContext";

export function DiagnosePage() {
  const { pushToast } = useToast();
  const {
    catalogResponse,
    selectedFile,
    handleSelectFile,
    previewImageUrl,
    heatmapUrl,
    dicomMeta,
    isStreaming,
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
    pipeline,
    totalLatencyMs,
    handleRunDiagnosis,
    handleCancel,
    handleResetCase,
    predictions,
    stage1LatencyMs,
    reportId,
    status,
    reportSource,
    isVlmStreaming,
    reportTtftMs,
    reportLatencyMs,
    findingsEn,
    impressionEn,
    moTaVi,
    setMoTaVi,
    ketLuanVi,
    setKetLuanVi,
    maBsDocKq,
    setMaBsDocKq,
    auditLogs,
    isSavingReview,
    handleFinalize,
    refreshReportById,
  } = useWorkstation();

  return (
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
  );
}
