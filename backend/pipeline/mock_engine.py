import hashlib
import io
import threading
import time
from collections.abc import Iterator

from PIL import Image

from backend.core.schemas import (
    ClassificationResult,
    ClassifierMetadata,
    DiseasePrediction,
    EngineHealth,
    ModelMetadata,
    ReportStreamChunk,
    VlmMetadata,
)
from backend.pipeline.heatmap import generate_mock_cam

DEFAULT_CHEXPERT_LABELS: list[str] = [
    "Atelectasis",
    "Cardiomegaly",
    "Consolidation",
    "Edema",
    "Enlarged Cardiomediastinum",
    "Fracture",
    "Lung Lesion",
    "Lung Opacity",
    "No Finding",
    "Pleural Effusion",
    "Pleural Other",
    "Pneumonia",
    "Pneumothorax",
    "Support Devices",
]

DEFAULT_THRESHOLDS: dict[str, float] = {
    "Atelectasis": 0.42,
    "Cardiomegaly": 0.45,
    "Consolidation": 0.44,
    "Edema": 0.46,
    "Enlarged Cardiomediastinum": 0.48,
    "Fracture": 0.50,
    "Lung Lesion": 0.45,
    "Lung Opacity": 0.43,
    "No Finding": 0.55,
    "Pleural Effusion": 0.50,
    "Pleural Other": 0.48,
    "Pneumonia": 0.45,
    "Pneumothorax": 0.40,
    "Support Devices": 0.50,
}


class MockInferenceEngine:
    """Deterministic mock engine matching `BaseInferenceEngine` for Backend/UI dev and CI."""

    def __init__(self, enable_vlm: bool = False, heatmap_max_size: int = 512) -> None:
        self._enable_vlm = enable_vlm
        self._heatmap_max_size = heatmap_max_size
        self._loaded = False

    def load(self) -> None:
        self._loaded = True

    def health(self) -> EngineHealth:
        return EngineHealth(
            classifier_ready=self._loaded,
            vlm_ready=self._loaded and self._enable_vlm,
            device="cpu-mock",
            message="MockInferenceEngine active (Contract-First mode)",
        )

    def get_model_info(self) -> ModelMetadata:
        return ModelMetadata(
            bundle_version="v0.1.0-mock",
            classifier=ClassifierMetadata(
                architecture="densenet121-mock",
                runtime="mock-python",
                input_size=[224, 224],
                labels=DEFAULT_CHEXPERT_LABELS,
                thresholds=DEFAULT_THRESHOLDS,
            ),
            vlm=VlmMetadata(
                enabled=self._enable_vlm,
                model_name="InternVL2.5-1B-LoRA-4bit-mock" if self._enable_vlm else None,
                runtime="mock-streamer" if self._enable_vlm else None,
                max_new_tokens=256,
            ),
        )

    def predict_classification(
        self,
        image_bytes: bytes,
        include_heatmap: bool = True,
    ) -> ClassificationResult:
        t0 = time.perf_counter()
        digest = hashlib.sha256(image_bytes).digest()
        seed = int.from_bytes(digest[:4], "big")

        predictions: list[DiseasePrediction] = []
        for idx, label in enumerate(DEFAULT_CHEXPERT_LABELS):
            raw = digest[(idx + 4) % len(digest)] / 255.0
            # Keep most pathologies low while making Cardiomegaly / Pleural Effusion realistic
            if label in {"Cardiomegaly", "Pleural Effusion"}:
                prob = round(0.35 + 0.55 * raw, 4)
            elif label == "No Finding":
                prob = round(0.10 + 0.25 * raw, 4)
            else:
                prob = round(0.05 + 0.48 * raw, 4)
            threshold = DEFAULT_THRESHOLDS[label]
            predictions.append(
                DiseasePrediction(
                    label=label,
                    probability=prob,
                    threshold=threshold,
                    positive=prob >= threshold,
                )
            )

        # Ensure at least one clean signal if everything fell below threshold
        if not any(p.positive for p in predictions):
            for p in predictions:
                if p.label == "No Finding":
                    p.probability = 0.86
                    p.positive = True
                    break

        predictions.sort(key=lambda x: x.probability, reverse=True)

        heatmap_url: str | None = None
        if include_heatmap:
            with Image.open(io.BytesIO(image_bytes)) as img:
                target_size = img.size
            heatmap_url = generate_mock_cam(
                seed=seed,
                target_size=target_size,
                max_size=self._heatmap_max_size,
            )

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return ClassificationResult(
            predictions=predictions,
            heatmap_base64=heatmap_url,
            latency_ms=latency_ms,
        )

    def stream_report(
        self,
        image_bytes: bytes,
        classification_hints: list[DiseasePrediction] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[ReportStreamChunk]:
        if not self._enable_vlm:
            return

        positives = [
            p.label for p in (classification_hints or []) if p.positive and p.label != "No Finding"
        ]
        if positives:
            joined = ", ".join(positives[:3])
            findings = (
                f"Mock radiology evaluation suggests findings compatible with {joined}. "
                "Cardiomediastinal contours and pleural spaces should be correlated clinically."
            )
            impression = " ".join(
                f"{idx + 1}. Possible {label}." for idx, label in enumerate(positives[:3])
            )
        else:
            findings = (
                "Both lung fields appear grossly clear without focal consolidation or large "
                "pleural effusion. The cardiac silhouette is within normal limits."
            )
            impression = "1. No acute cardiopulmonary abnormality identified."

        for token in findings.split(" "):
            if cancel_event and cancel_event.is_set():
                return
            yield ReportStreamChunk(token=f"{token} ", section="findings", is_final=False)
            time.sleep(0.015)

        imp_tokens = impression.split(" ")
        for idx, token in enumerate(imp_tokens):
            if cancel_event and cancel_event.is_set():
                return
            is_last = idx == len(imp_tokens) - 1
            yield ReportStreamChunk(token=f"{token} ", section="impression", is_final=is_last)
            time.sleep(0.015)
