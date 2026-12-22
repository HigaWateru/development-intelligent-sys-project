import type {
  ApiErrorEnvelope,
  DiagnoseResponse,
  HealthResponse,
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

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly rawMessage: string;

  constructor(params: {
    code: string;
    status: number;
    message: string;
    rawMessage: string;
    requestId?: string;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.code = params.code;
    this.status = params.status;
    this.requestId = params.requestId;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.rawMessage = params.rawMessage;
  }
}

export function formatVietnameseError(
  code: string,
  fallbackMessage: string,
  retryAfterSeconds?: number
): string {
  switch (code) {
    case "INVALID_IMAGE_FORMAT":
      return "Định dạng tệp không hợp lệ. Vui lòng chọn ảnh X-quang chuẩn DICOM (.dcm), PNG hoặc JPG/JPEG.";
    case "INVALID_DICOM_FILE":
      return "Tệp DICOM (.dcm) bị lỗi hoặc không thể giải mã dữ liệu pixel. Vui lòng kiểm tra lại tệp nguồn từ PACS.";
    case "IMAGE_TOO_LARGE":
      return "Dung lượng tệp vượt quá giới hạn cho phép (tối đa 25 MB cho DICOM, 15 MB cho PNG/JPG).";
    case "QUEUE_FULL": {
      const wait = retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds : 2;
      return `Hệ thống AI đang bận xử lý ca trước (hàng đợi đầy). Vui lòng thử lại sau khoảng ${wait} giây.`;
    }
    case "MODEL_NOT_READY":
      return "Mô hình AI chưa sẵn sàng trên máy chủ. Vui lòng kiểm tra trạng thái hệ thống ở thanh trên cùng.";
    case "INFERENCE_TIMEOUT":
      return "Quá thời gian suy luận AI (timeout). Nếu đã có kết quả phân loại, hệ thống sẽ tự chuyển sang báo cáo mẫu tiếng Việt.";
    case "REPORT_NOT_FOUND":
      return "Không tìm thấy phiếu chẩn đoán này trong cơ sở dữ liệu.";
    case "REPORT_NOT_FINALIZED":
      return "Phiếu đang ở trạng thái bản nháp (preliminary) hoặc thiếu mã bác sĩ đọc kết quả (MA_BS_DOC_KQ). Vui lòng ký xác nhận (Final) trước khi xuất XML4 chính thức.";
    case "SCHEMA_VALIDATION_FAILED":
      return `Dữ liệu XML4 không vượt qua kiểm tra XSD Quyết định 130/QĐ-BYT: ${fallbackMessage}`;
    case "INTERNAL_ERROR":
      return "Lỗi nội bộ máy chủ. Vui lòng thử lại hoặc liên hệ quản trị hệ thống.";
    default:
      return fallbackMessage || "Đã xảy ra lỗi không xác định khi kết nối máy chủ.";
  }
}

async function parseApiError(res: Response): Promise<ApiError> {
  const retryHeader = res.headers.get("Retry-After");
  const retryParsed = retryHeader ? Number.parseInt(retryHeader, 10) : NaN;
  const retryAfterSeconds = Number.isFinite(retryParsed) && retryParsed > 0 ? retryParsed : undefined;

  let code = `HTTP_${res.status}`;
  let rawMessage = res.statusText || `HTTP ${res.status}`;
  let requestId: string | undefined;

  try {
    const body = (await res.json()) as Partial<ApiErrorEnvelope>;
    if (body?.error?.code) {
      code = body.error.code;
      rawMessage = body.error.message || rawMessage;
      requestId = body.error.request_id;
    }
  } catch {
    // Response is not JSON; keep fallback status info
  }

  return new ApiError({
    code,
    status: res.status,
    requestId,
    retryAfterSeconds,
    rawMessage,
    message: formatVietnameseError(code, rawMessage, retryAfterSeconds),
  });
}

function parseFilenameFromDisposition(
  header: string | null,
  fallback: string
): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const simpleMatch = header.match(/filename="?([^";]+)"?/i);
  return simpleMatch?.[1]?.trim() || fallback;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(apiUrl("/health"));
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as HealthResponse;
}

/**
 * `/ready` returns HTTP 200 when ready and HTTP 503 with the same ReadyResponse JSON
 * when not ready (e.g. model still loading or DB down). Parse JSON for both statuses.
 */
export async function fetchReady(): Promise<ReadyResponse> {
  const res = await fetch(apiUrl("/ready"));
  if (res.status === 200 || res.status === 503) {
    return (await res.json()) as ReadyResponse;
  }
  throw await parseApiError(res);
}

export async function fetchModels(): Promise<ModelMetadata> {
  const res = await fetch(apiUrl("/api/v1/models"));
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as ModelMetadata;
}

export async function fetchIcd10Catalog(): Promise<MohCatalogResponse> {
  const res = await fetch(apiUrl("/api/v1/catalog/icd10"));
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as MohCatalogResponse;
}

export interface DiagnoseOptions {
  file: File;
  maLk?: string;
  patientId?: string;
  maDichVu?: string;
  includeHeatmap?: boolean;
  generateReport?: boolean;
  useGuidedPrompt?: boolean;
  signal?: AbortSignal;
}

export interface StreamDiagnoseOptions extends DiagnoseOptions {
  onMetadata?: (ev: SseMetadataEvent) => void;
  onClassification?: (ev: SseClassificationEvent) => void;
  onToken?: (ev: SseTokenEvent) => void;
  onComplete?: (ev: SseCompleteEvent) => void;
  onError?: (ev: SseErrorEvent) => void;
}

function dispatchSseBlock(block: string, opts: StreamDiagnoseOptions): void {
  const trimmed = block.trim();
  if (!trimmed) return;

  const lines = trimmed.split("\n");
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith(":")) continue; // SSE comment/keep-alive
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(dataLines.join("\n"));
  } catch {
    return;
  }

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
      // Do NOT abort reading here: backend may emit INFERENCE_TIMEOUT and then
      // immediately fall back to Vietnamese template + emit report_complete.
      opts.onError?.(parsed as SseErrorEvent);
      break;
    default:
      break;
  }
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

  const res = await fetch(apiUrl("/api/v1/diagnose/stream"), {
    method: "POST",
    body: form,
    signal: opts.signal,
  });

  if (!res.ok) {
    throw await parseApiError(res);
  }
  if (!res.body) {
    throw new Error("Luồng phản hồi từ máy chủ trống.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      // Normalize CRLF -> LF before splitting SSE frame boundaries
      buffer = buffer.replace(/\r\n/g, "\n");

      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        dispatchSseBlock(block, opts);
      }
    }

    // Flush any remaining buffered SSE block after stream closes
    if (buffer.trim()) {
      dispatchSseBlock(buffer, opts);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function diagnoseSync(
  opts: DiagnoseOptions & { includeFhir?: boolean }
): Promise<DiagnoseResponse> {
  const form = new FormData();
  form.append("file", opts.file);
  if (opts.maLk) form.append("ma_lk", opts.maLk);
  if (opts.patientId) form.append("patient_id", opts.patientId);
  if (opts.maDichVu) form.append("ma_dich_vu", opts.maDichVu);
  form.append("include_heatmap", String(opts.includeHeatmap ?? true));
  form.append("generate_report", String(opts.generateReport ?? true));
  form.append("use_guided_prompt", String(opts.useGuidedPrompt ?? true));
  form.append("include_fhir", String(opts.includeFhir ?? false));

  const res = await fetch(apiUrl("/api/v1/diagnose"), {
    method: "POST",
    body: form,
    signal: opts.signal,
  });

  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as DiagnoseResponse;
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
): Promise<{
  content: string;
  contentType: string;
  filename: string;
  statusHeader: string;
}> {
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
    format === "xml130" ? `XML4_${reportId}.${fallbackExt}` : `FHIR_${reportId}.${fallbackExt}`;
  const filename = parseFilenameFromDisposition(
    res.headers.get("Content-Disposition"),
    fallbackName
  );
  return { content, contentType, filename, statusHeader };
}
