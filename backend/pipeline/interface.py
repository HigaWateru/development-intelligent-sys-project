import threading
from collections.abc import Iterator
from typing import Protocol

from backend.core.schemas import (
    ClassificationResult,
    DiseasePrediction,
    EngineHealth,
    ModelMetadata,
    ReportStreamChunk,
)


class VlmRunnerProtocol(Protocol):
    """Optional pluggable VLM streamer interface (e.g., MLC-LLM, vLLM, llama.cpp, Transformers)."""

    @property
    def is_ready(self) -> bool: ...

    @property
    def model_name(self) -> str: ...

    @property
    def runtime(self) -> str: ...

    def stream_report(
        self,
        image_bytes: bytes,
        classification_hints: list[DiseasePrediction] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[ReportStreamChunk]: ...


class BaseInferenceEngine(Protocol):
    """Contract between Backend and AI Team (see docs/spec.md Section 3.2).

    The AI engine processes preprocessed image bytes only and returns raw model outputs.
    All Vietnamese MOH standard mappings (DICOM, ICD-10, XML4, HL7 FHIR R4) live in Backend.
    """

    def load(self) -> None: ...

    def health(self) -> EngineHealth: ...

    def get_model_info(self) -> ModelMetadata: ...

    def predict_classification(
        self,
        image_bytes: bytes,
        include_heatmap: bool = True,
    ) -> ClassificationResult: ...

    def stream_report(
        self,
        image_bytes: bytes,
        classification_hints: list[DiseasePrediction] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[ReportStreamChunk]: ...
