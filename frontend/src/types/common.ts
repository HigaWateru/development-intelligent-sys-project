export type AppTab = "diagnose" | "history" | "icd10";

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

export interface ApiErrorEnvelope {
  error: {
    code: ErrorCode | string;
    message: string;
    request_id: string;
  };
}

export interface ToastMessage {
  id: number;
  kind: "success" | "warning" | "error";
  text: string;
}

export type PipelineStageState = "idle" | "active" | "done" | "warn" | "error";

export interface PipelineProgress {
  stage0: PipelineStageState;
  stage1: PipelineStageState;
  stage2: PipelineStageState;
  stage3: PipelineStageState;
}
