import importlib
import io
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import numpy as np
from PIL import Image

from src.core.logging import get_logger
from src.core.schemas import (
    ClassificationResult,
    ClassifierMetadata,
    DiseasePrediction,
    EngineHealth,
    ModelMetadata,
    ReportStreamChunk,
    VlmMetadata,
)
from src.pipeline.bundle import ModelBundle, load_model_bundle
from src.pipeline.heatmap import compute_gradient_free_cam
from src.pipeline.interface import VlmRunnerProtocol

logger = get_logger(__name__)


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -40.0, 40.0)))


class RealInferenceEngine:
    """Production engine loading ONNX Classifier (+ optional dual-output CAM) and optional VLM.

    To plug in trained AI models without changing Backend code:
      1. Place exported files under `artifacts/serving/` (see `artifacts/serving/README.md`).
      2. Install optional AI extras: `pip install -e ".[ai]"`.
      3. Set `ENGINE_MODE=real` (and optionally `ENABLE_VLM=true`) in `.env`.
    """

    def __init__(
        self,
        bundle_dir: Path,
        enable_vlm: bool = False,
        heatmap_max_size: int = 512,
        vlm_runner: VlmRunnerProtocol | None = None,
    ) -> None:
        self._bundle_dir = bundle_dir
        self._enable_vlm = enable_vlm
        self._heatmap_max_size = heatmap_max_size
        self._vlm_runner = vlm_runner

        self._bundle: ModelBundle | None = None
        self._session = None
        self._input_name: str = ""
        self._cam_weights: np.ndarray | None = None
        self._device = "cpu"
        self._load_error: str | None = None

    def load(self) -> None:
        try:
            self._bundle = load_model_bundle(self._bundle_dir)
            if self._bundle.classifier is None:
                raise FileNotFoundError(
                    f"Missing classifier/model.onnx inside {self._bundle_dir}"
                )

            # Dynamic import so base Backend installs stay lightweight without `[ai]` extras.
            try:
                ort = importlib.import_module("onnxruntime")
            except ModuleNotFoundError as exc:
                raise RuntimeError(
                    'onnxruntime is not installed. Run `pip install -e ".[ai]"` '
                    "to use ENGINE_MODE=real."
                ) from exc

            available = ort.get_available_providers()
            providers = (
                ["CUDAExecutionProvider", "CPUExecutionProvider"]
                if "CUDAExecutionProvider" in available
                else ["CPUExecutionProvider"]
            )
            self._device = "cuda:0" if "CUDAExecutionProvider" in available else "cpu"
            self._session = ort.InferenceSession(
                str(self._bundle.classifier.model_path),
                providers=providers,
            )
            self._input_name = self._session.get_inputs()[0].name

            if self._bundle.classifier.cam_weights_path is not None:
                self._cam_weights = np.load(self._bundle.classifier.cam_weights_path)

            if (
                self._enable_vlm
                and self._vlm_runner is not None
                and hasattr(self._vlm_runner, "load")
            ):
                self._vlm_runner.load()

            self._load_error = None
            logger.info(
                "Loaded ONNX classifier from %s on device=%s outputs=%d",
                self._bundle.classifier.model_path,
                self._device,
                len(self._session.get_outputs()),
            )
        except Exception as exc:
            self._load_error = str(exc)
            logger.error("Failed to load RealInferenceEngine: %s", exc)

    def health(self) -> EngineHealth:
        clf_ready = self._session is not None and self._bundle is not None
        vlm_ready = bool(self._enable_vlm and self._vlm_runner and self._vlm_runner.is_ready)
        msg = self._load_error or "ok"
        return EngineHealth(
            classifier_ready=clf_ready,
            vlm_ready=vlm_ready,
            device=self._device,
            message=msg,
        )

    def get_model_info(self) -> ModelMetadata:
        if self._bundle is None or self._bundle.classifier is None:
            return ModelMetadata(
                bundle_version="unavailable",
                classifier=ClassifierMetadata(
                    architecture="unloaded",
                    runtime="onnxruntime",
                    input_size=[224, 224],
                    labels=[],
                    thresholds={},
                ),
                vlm=VlmMetadata(enabled=self._enable_vlm),
            )

        clf = self._bundle.classifier
        vlm_meta = VlmMetadata(
            enabled=self._enable_vlm,
            model_name=(
                self._vlm_runner.model_name
                if self._vlm_runner is not None
                else (self._bundle.vlm.model_name if self._bundle.vlm else None)
            ),
            runtime=(
                self._vlm_runner.runtime
                if self._vlm_runner is not None
                else (self._bundle.vlm.runtime if self._bundle.vlm else None)
            ),
            max_new_tokens=int(
                self._bundle.vlm.generation_config.get("max_new_tokens", 256)
                if self._bundle.vlm
                else 256
            ),
        )
        return ModelMetadata(
            bundle_version=self._bundle.bundle_version,
            classifier=ClassifierMetadata(
                architecture=clf.architecture,
                runtime=clf.runtime,
                input_size=[int(x) for x in clf.preprocess.get("input_size", [224, 224])],
                labels=clf.labels,
                thresholds=clf.thresholds,
            ),
            vlm=vlm_meta,
        )

    def _preprocess(self, image_bytes: bytes) -> tuple[np.ndarray, tuple[int, int]]:
        assert self._bundle is not None and self._bundle.classifier is not None
        prep = self._bundle.classifier.preprocess
        input_h, input_w = prep.get("input_size", [224, 224])
        mean = np.asarray(prep.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
        std = np.asarray(prep.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)
        color_space = prep.get("color_space", "RGB")

        with Image.open(io.BytesIO(image_bytes)) as img:
            orig_size = img.size
            converted = img.convert(color_space)
            resized = converted.resize((int(input_w), int(input_h)), Image.Resampling.BILINEAR)
            arr = np.asarray(resized, dtype=np.float32) / 255.0

        if color_space == "L":
            arr = (arr - mean[0]) / std[0]
            tensor = arr[None, None, :, :]
        else:
            arr = (arr - mean) / std
            tensor = np.transpose(arr, (2, 0, 1))[None, :, :, :]
        return tensor.astype(np.float32), orig_size

    def predict_classification(
        self,
        image_bytes: bytes,
        include_heatmap: bool = True,
    ) -> ClassificationResult:
        if self._session is None or self._bundle is None or self._bundle.classifier is None:
            raise RuntimeError("ONNX classifier session is not loaded.")

        t0 = time.perf_counter()
        clf = self._bundle.classifier
        tensor, orig_size = self._preprocess(image_bytes)
        outputs = self._session.run(None, {self._input_name: tensor})

        logits = np.asarray(outputs[0], dtype=np.float32).reshape(-1)
        probs = _sigmoid(logits)

        predictions: list[DiseasePrediction] = []
        for idx, label in enumerate(clf.labels):
            prob = float(probs[idx]) if idx < len(probs) else 0.0
            threshold = float(clf.thresholds.get(label, 0.5))
            predictions.append(
                DiseasePrediction(
                    label=label,
                    probability=round(prob, 4),
                    threshold=threshold,
                    positive=prob >= threshold,
                )
            )

        top_idx = int(np.argmax(probs)) if len(probs) > 0 else 0
        heatmap_url: str | None = None
        if include_heatmap and len(outputs) >= 2 and self._cam_weights is not None:
            heatmap_url = compute_gradient_free_cam(
                feature_map=outputs[1],
                cam_weights=self._cam_weights,
                class_index=top_idx,
                target_size=orig_size,
                max_size=self._heatmap_max_size,
            )

        predictions.sort(key=lambda x: x.probability, reverse=True)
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
        if not self._enable_vlm or self._vlm_runner is None or not self._vlm_runner.is_ready:
            return
        yield from self._vlm_runner.stream_report(
            image_bytes=image_bytes,
            classification_hints=classification_hints,
            cancel_event=cancel_event,
        )
