import { apiUrl, parseApiError } from "../lib/apiClient";
import type {
  DiagnoseResponse,
  SseClassificationEvent,
  SseCompleteEvent,
  SseErrorEvent,
  SseMetadataEvent,
  SseTokenEvent,
} from "../types";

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

function buildDiagnoseFormData(opts: DiagnoseOptions): FormData {
  const form = new FormData();
  form.append("file", opts.file);
  if (opts.maLk) form.append("ma_lk", opts.maLk);
  if (opts.patientId) form.append("patient_id", opts.patientId);
  if (opts.maDichVu) form.append("ma_dich_vu", opts.maDichVu);
  form.append("include_heatmap", String(opts.includeHeatmap ?? true));
  form.append("generate_report", String(opts.generateReport ?? true));
  form.append("use_guided_prompt", String(opts.useGuidedPrompt ?? true));
  return form;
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
  const form = buildDiagnoseFormData(opts);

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
  const form = buildDiagnoseFormData(opts);
  form.append("include_fhir", String(opts.includeFhir ?? false));

  const res = await fetch(apiUrl("/api/v1/diagnose"), {
    method: "POST",
    body: form,
    signal: opts.signal,
  });

  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as DiagnoseResponse;
}
