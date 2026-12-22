import {
  apiUrl,
  parseApiError,
  parseFilenameFromDisposition,
} from "../lib/apiClient";
import type {
  MohReportRecord,
  ReportListResponse,
  ReviewRequest,
} from "../types";

export interface ExportReportResult {
  content: string;
  contentType: string;
  filename: string;
  statusHeader: string;
}

export async function listReports(params?: {
  status?: string;
  ma_lk?: string;
  patient_id?: string;
  limit?: number;
  offset?: number;
}): Promise<ReportListResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.ma_lk) qs.set("ma_lk", params.ma_lk);
  if (params?.patient_id) qs.set("patient_id", params.patient_id);
  qs.set("limit", String(params?.limit ?? 15));
  qs.set("offset", String(params?.offset ?? 0));

  const res = await fetch(apiUrl(`/api/v1/reports?${qs.toString()}`));
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as ReportListResponse;
}

export async function getReport(reportId: string): Promise<MohReportRecord> {
  const res = await fetch(apiUrl(`/api/v1/reports/${encodeURIComponent(reportId)}`));
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as MohReportRecord;
}

export async function reviewReport(
  reportId: string,
  payload: ReviewRequest
): Promise<MohReportRecord> {
  const res = await fetch(
    apiUrl(`/api/v1/reports/${encodeURIComponent(reportId)}/review`),
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as MohReportRecord;
}

export async function exportReport(
  reportId: string,
  format: "xml130" | "fhir_json",
  allowPreliminary = false
): Promise<ExportReportResult> {
  const qs = new URLSearchParams({
    format,
    allow_preliminary: String(allowPreliminary),
  });
  const res = await fetch(
    apiUrl(`/api/v1/reports/${encodeURIComponent(reportId)}/export?${qs.toString()}`)
  );
  if (!res.ok) throw await parseApiError(res);

  const content = await res.text();
  const contentType = res.headers.get("Content-Type") ?? "text/plain";
  const statusHeader = res.headers.get("X-Report-Status") ?? "unknown";
  const fallbackExt = format === "xml130" ? "xml" : "json";
  const fallbackName =
    format === "xml130"
      ? `XML4_${reportId}.${fallbackExt}`
      : `FHIR_${reportId}.${fallbackExt}`;
  const filename = parseFilenameFromDisposition(
    res.headers.get("Content-Disposition"),
    fallbackName
  );
  return { content, contentType, filename, statusHeader };
}
