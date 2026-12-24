import type { DicomMetadata, DiseasePrediction, ReportSource } from "./diagnosis";

export type ReportStatus = "preliminary" | "final" | "amended";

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
  findings_vi?: string;
  impression_vi?: string;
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
