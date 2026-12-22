import { apiUrl, parseApiError } from "../lib/apiClient";
import type { HealthResponse, ModelMetadata, ReadyResponse } from "../types";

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
