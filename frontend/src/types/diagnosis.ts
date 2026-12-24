import type { ReportStatus } from "./report";

export type ReportSource = "vlm" | "template_fallback" | "disabled";
export type ReportSection = "findings" | "impression";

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
  findings_vi?: string;
  impression_vi?: string;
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
