export type ReportStatus = "preliminary" | "final" | "amended";
export type ReportSource = "vlm" | "template_fallback" | "disabled";
export type ReportSection = "findings" | "impression";

export type ErrorCode =
  | "INVALID_IMAGE_FORMAT"
  | "INVALID_DICOM_FILE"
  | "IMAGE_TOO_LARGE"
  | "QUEUE_FULL"
  | "MODEL_NOT_READY"
  | "INFERENCE_TIMEOUT"
  | "REPORT_NOT_FOUND"
  | "REPORT_NOT_FINALIZED"
  | "SCHEMA_VALIDATION_FAILED"
  | "INTERNAL_ERROR";

export interface HealthResponse {
  status: "alive";
  uptime_s: number;
  version: string;
}

export interface ReadyResponse {
  status: "ready" | "not_ready";
  classifier_ready: boolean;
  vlm_enabled: boolean;
  vlm_ready: boolean;
  db_ready: boolean;
  queue_depth: number;
  device: string;
  ram_used_mb: number;
  engine_mode: string;
}

export interface ClassifierMetadata {
  architecture: string;
  runtime: string;
  input_size: number[];
  labels: string[];
  thresholds: Record<string, number>;
}

export interface VlmMetadata {
  enabled: boolean;
  model_name: string | null;
  runtime: string | null;
  max_new_tokens: number;
}

export interface ModelMetadata {
  bundle_version: string;
  classifier: ClassifierMetadata;
  vlm: VlmMetadata;
}

export interface DiseasePrediction {
  label: string;
  label_vi: string;
  icd10_code: string;
  probability: number;
  threshold: number;
  positive: boolean;
}

export interface ClassificationResult {
  predictions: DiseasePrediction[];
  heatmap_base64: string | null;
  latency_ms: number;
}

export interface DicomMetadata {
  is_dicom: boolean;
  patient_id: string | null;
  study_instance_uid: string | null;
  series_instance_uid: string | null;
  sop_instance_uid: string | null;
  modality: string | null;
  view_position: string | null;
  photometric_interpretation: string | null;
  study_date: string | null;
  institution_name: string | null;
  original_width: number | null;
  original_height: number | null;
  preview_image_base64: string | null;
}

export interface ReportContent {
  findings_en: string;
  impression_en: string;
  mo_ta_vi: string;
  ket_luan_vi: string;
  raw_text: string;
  source: ReportSource;
  ttft_ms: number | null;
  latency_ms: number;
}

export interface ExportUrls {
  xml130: string;
  fhir_json: string;
}

export interface DiagnoseResponse {
  request_id: string;
  report_id: string;
  status: ReportStatus;
  dicom_metadata: DicomMetadata;
  classification: ClassificationResult;
  report: ReportContent;
  icd10_codes: string[];
  export_urls: ExportUrls;
  fhir_bundle: Record<string, unknown> | null;
  total_latency_ms: number;
  model_bundle_version: string;
}

export interface AuditLogEntry {
  id: number;
  report_id: string;
  action: string;
  actor: string;
  detail: string;
  created_at: string;
}

export interface MohReportRecord {
  report_id: string;
  request_id: string;
  ma_lk: string;
  ma_dich_vu: string;
  ma_chi_so: string;
  ten_chi_so: string;
  status: ReportStatus;
  dicom_metadata: DicomMetadata;
  predictions: DiseasePrediction[];
  heatmap_base64: string | null;
  findings_en: string;
  impression_en: string;
  mo_ta_vi: string;
  ket_luan_vi: string;
  report_source: ReportSource;
  icd10_codes: string[];
  ma_bs_doc_kq: string;
  ngay_kq: string;
  model_bundle_version: string;
  stage1_latency_ms: number;
  total_latency_ms: number;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  audit_logs: AuditLogEntry[];
}

export interface ReportListResponse {
  items: MohReportRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface ReviewRequest {
  mo_ta_vi: string;
  ket_luan_vi: string;
  icd10_codes: string[];
  ma_bs_doc_kq: string;
  status: "final" | "amended";
}

export interface MohServiceInfo {
  ma_dich_vu: string;
  ma_chi_so: string;
  ten_chi_so: string;
  loinc_code: string;
  loinc_display: string;
}

export interface CatalogEntry {
  ai_label: string;
  label_vi: string;
  icd10_code: string;
  icd10_name_vi: string;
  finding_template_vi: string;
  impression_template_vi: string;
}

export interface MohCatalogResponse {
  default_service: MohServiceInfo;
  services: MohServiceInfo[];
  pathologies: CatalogEntry[];
}

export interface SseMetadataEvent {
  request_id: string;
  report_id: string;
  status: ReportStatus;
  dicom_metadata: DicomMetadata;
}

export interface SseClassificationEvent {
  predictions: DiseasePrediction[];
  heatmap_base64: string | null;
  icd10_codes: string[];
  latency_ms: number;
}

export interface SseTokenEvent {
  token: string;
  section: ReportSection;
}

export interface SseCompleteEvent {
  request_id: string;
  report_id: string;
  status: ReportStatus;
  report: ReportContent;
  icd10_codes: string[];
  export_urls: ExportUrls;
  total_latency_ms: number;
  model_bundle_version: string;
}

export interface SseErrorEvent {
  code: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: ErrorCode | string;
    message: string;
    request_id: string;
  };
}

export type PipelineStageState = "idle" | "active" | "done" | "warn" | "error";

export interface PipelineProgress {
  stage0: PipelineStageState;
  stage1: PipelineStageState;
  stage2: PipelineStageState;
  stage3: PipelineStageState;
}
