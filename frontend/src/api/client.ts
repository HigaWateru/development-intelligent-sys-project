import type {
  ApiErrorEnvelope,
  ModelMetadata,
  MohCatalogResponse,
  MohReportRecord,
  ReadyResponse,
  ReportListResponse,
  ReviewRequest,
  SseClassificationEvent,
  SseCompleteEvent,
  SseErrorEvent,
  SseMetadataEvent,
  SseTokenEvent,
} from "../types/api";

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as ApiErrorEnvelope;
    if (body?.error?.message) {
      return `${body.error.code}: ${body.error.message}`;
    }
  } catch {
    // ignore JSON parse failure
  }
  return `HTTP ${res.status}: ${res.statusText}`;
}

export async function fetchReady(): Promise<ReadyResponse> {
  const res = await fetch("/ready");
  return (await res.json()) as ReadyResponse;
}

export async function fetchModels(): Promise<ModelMetadata> {
  const res = await fetch("/api/v1/models");
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as ModelMetadata;
}

export async function fetchIcd10Catalog(): Promise<MohCatalogResponse> {
  const res = await fetch("/api/v1/catalog/icd10");
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MohCatalogResponse;
}

export interface StreamDiagnoseOptions {
  file: File;
  maLk?: string;
  patientId?: string;
  maDichVu?: string;
  includeHeatmap?: boolean;
  generateReport?: boolean;
  useGuidedPrompt?: boolean;
  signal?: AbortSignal;
  onMetadata?: (ev: SseMetadataEvent) => void;
  onClassification?: (ev: SseClassificationEvent) => void;
  onToken?: (ev: SseTokenEvent) => void;
  onComplete?: (ev: SseCompleteEvent) => void;
  onError?: (ev: SseErrorEvent) => void;
}

export async function streamDiagnose(opts: StreamDiagnoseOptions): Promise<void> {
  const form = new FormData();
  form.append("file", opts.file);
  if (opts.maLk) form.append("ma_lk", opts.maLk);
  if (opts.patientId) form.append("patient_id", opts.patientId);
  if (opts.maDichVu) form.append("ma_dich_vu", opts.maDichVu);
  form.append("include_heatmap", String(opts.includeHeatmap ?? true));
  form.append("generate_report", String(opts.generateReport ?? true));
  form.append("use_guided_prompt", String(opts.useGuidedPrompt ?? true));

  const res = await fetch("/api/v1/diagnose/stream", {
    method: "POST",
    body: form,
    signal: opts.signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  if (!res.body) {
    throw new Error("Server response stream is empty.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      const lines = block.split("\n");
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) continue;

      const parsed = JSON.parse(dataLines.join("\n"));
      switch (eventName) {
        case "metadata":
          opts.onMetadata?.(parsed as SseMetadataEvent);
          break;
        case "classification":
          opts.onClassification?.(parsed as SseClassificationEvent);
          break;
        case "report_token":
          opts.onToken?.(parsed as SseTokenEvent);
          break;
        case "report_complete":
          opts.onComplete?.(parsed as SseCompleteEvent);
          break;
        case "error":
          opts.onError?.(parsed as SseErrorEvent);
          break;
        default:
          break;
      }
    }
  }
}

export async function listReports(params?: {
  status?: string;
  ma_lk?: string;
  limit?: number;
  offset?: number;
}): Promise<ReportListResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.ma_lk) qs.set("ma_lk", params.ma_lk);
  qs.set("limit", String(params?.limit ?? 20));
  qs.set("offset", String(params?.offset ?? 0));

  const res = await fetch(`/api/v1/reports?${qs.toString()}`);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as ReportListResponse;
}

export async function getReport(reportId: string): Promise<MohReportRecord> {
  const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}`);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MohReportRecord;
}

export async function reviewReport(
  reportId: string,
  payload: ReviewRequest
): Promise<MohReportRecord> {
  const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/review`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MohReportRecord;
}

export async function exportReport(
  reportId: string,
  format: "xml130" | "fhir_json",
  allowPreliminary = false
): Promise<{ content: string; contentType: string; filename: string; statusHeader: string }> {
  const qs = new URLSearchParams({
    format,
    allow_preliminary: String(allowPreliminary),
  });
  const res = await fetch(
    `/api/v1/reports/${encodeURIComponent(reportId)}/export?${qs.toString()}`
  );
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const content = await res.text();
  const contentType = res.headers.get("Content-Type") ?? "text/plain";
  const statusHeader = res.headers.get("X-Report-Status") ?? "unknown";
  const ext = format === "xml130" ? "xml" : "json";
  const filename = format === "xml130" ? `XML4_${reportId}.${ext}` : `FHIR_${reportId}.${ext}`;
  return { content, contentType, filename, statusHeader };
}
