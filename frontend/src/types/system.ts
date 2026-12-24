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
