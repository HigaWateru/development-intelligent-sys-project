import type { PipelineProgress } from "../types";

export const INITIAL_PIPELINE: PipelineProgress = {
  stage0: "idle",
  stage1: "idle",
  stage2: "idle",
  stage3: "idle",
};

export function markActiveStagesError(prev: PipelineProgress): PipelineProgress {
  return {
    stage0: prev.stage0 === "active" ? "error" : prev.stage0,
    stage1: prev.stage1 === "active" ? "error" : prev.stage1,
    stage2: prev.stage2 === "active" ? "error" : prev.stage2,
    stage3: prev.stage3 === "active" ? "error" : prev.stage3,
  };
}

export function resetActiveStagesToIdle(prev: PipelineProgress): PipelineProgress {
  return {
    stage0: prev.stage0 === "active" ? "idle" : prev.stage0,
    stage1: prev.stage1 === "active" ? "idle" : prev.stage1,
    stage2: prev.stage2 === "active" ? "idle" : prev.stage2,
    stage3: prev.stage3 === "active" ? "idle" : prev.stage3,
  };
}
