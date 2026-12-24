import importlib
import io
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import numpy as np
from PIL import Image

from backend.core.logging import get_logger
from backend.core.schemas import (
    ClassificationResult,
    ClassifierMetadata,
    DiseasePrediction,
    EngineHealth,
    ModelMetadata,
    ReportStreamChunk,
    VlmMetadata,
)
from backend.pipeline.bundle import ModelBundle, load_model_bundle, verify_bundle_checksums
from backend.pipeline.heatmap import (
    compute_gradient_free_cam,
    compute_vit_attention_rollout,
    compute_vit_token_cam,
)
from backend.pipeline.interface import VlmRunnerProtocol

logger = get_logger(__name__)


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -40.0, 40.0)))


class RealInferenceEngine:
    """Production engine loading ONNX Classifier (+ CNN/ViT XAI) and optional VLM runner.

    Supports all 4 CLO1 architectures without Backend code changes:
      - CNN (`DenseNet121`, `ResNet50`, `EfficientNet-B4`): dual-output ONNX
        `(logits, last_conv_feature_map)` + `cam_weights.npy` -> gradient-free CAM.
      - `DenseNet121` (`TorchXRayVision` pretrained): `normalize_mode="torchxrayvision"`
        (`color_space="L"`, scaled to `[-1024, 1024]`).
      - `ViT`: dual-output ONNX returning attention weights (`attention_rollout`)
        or final LayerNorm patch tokens (`token_norm`).
    """

    def __init__(
        self,
        bundle_dir: Path,
        enable_vlm: bool = False,
        heatmap_max_size: int = 512,
        vlm_runner: VlmRunnerProtocol | None = None,
        verify_checksums: bool = False,
        warmup_on_startup: bool = True,
    ) -> None:
        self._bundle_dir = bundle_dir
        self._enable_vlm = enable_vlm
        self._heatmap_max_size = heatmap_max_size
        self._vlm_runner = vlm_runner
        self._verify_checksums = verify_checksums
        self._warmup_on_startup = warmup_on_startup

        self._bundle: ModelBundle | None = None
        self._session = None
        self._input_name: str = ""
        self._cam_weights: np.ndarray | None = None
        self._device = "cpu"
        self._load_error: str | None = None

    def load(self) -> None:
        try:
            self._bundle = load_model_bundle(self._bundle_dir)
            if self._verify_checksums:
                checksum_errors = verify_bundle_checksums(self._bundle)
                if checksum_errors:
                    raise ValueError(
                        f"Bundle checksum verification failed: {'; '.join(checksum_errors)}"
                    )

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

            if self._warmup_on_startup:
                self._warmup()

            self._load_error = None
            logger.info(
                "Loaded ONNX classifier | arch=%s path=%s device=%s outputs=%d xai=%s",
                self._bundle.classifier.architecture,
                self._bundle.classifier.model_path,
                self._device,
                len(self._session.get_outputs()),
                self._bundle.classifier.xai_method,
            )
        except Exception as exc:
            self._load_error = str(exc)
            logger.error("Failed to load RealInferenceEngine: %s", exc)

    def _warmup(self) -> None:
        """Run one dummy forward pass so CUDA/ONNX Runtime pools initialize before `/ready`."""
        if self._session is None or self._bundle is None or self._bundle.classifier is None:
            return
        prep = self._bundle.classifier.preprocess
        input_h, input_w = prep.get("input_size", [224, 224])
        channels = 1 if prep.get("color_space", "RGB") == "L" else 3
        dummy = np.zeros((1, channels, int(input_h), int(input_w)), dtype=np.float32)
        self._session.run(None, {self._input_name: dummy})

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
        normalize_mode = str(prep.get("normalize_mode", "imagenet")).lower()
        color_space = str(prep.get("color_space", "RGB"))

        if normalize_mode == "torchxrayvision":
            color_space = "L"

        with Image.open(io.BytesIO(image_bytes)) as img:
            orig_size = img.size
            converted = img.convert(color_space)
            resized = converted.resize((int(input_w), int(input_h)), Image.Resampling.BILINEAR)
            arr_u8 = np.asarray(resized, dtype=np.float32)

        if normalize_mode == "torchxrayvision":
            # Standard TorchXRayVision scaling: [0, 255] -> [-1024, 1024]
            scaled = (2.0 * (arr_u8 / 255.0) - 1.0) * 1024.0
            tensor = scaled[None, None, :, :]
            return tensor.astype(np.float32), orig_size

        mean = np.asarray(prep.get("mean", [0.485, 0.456, 0.406]), dtype=np.float32)
        std = np.asarray(prep.get("std", [0.229, 0.224, 0.225]), dtype=np.float32)
        arr = arr_u8 / 255.0

        if color_space == "L":
            arr = (arr - mean[0]) / std[0]
            tensor = arr[None, None, :, :]
        else:
            arr = (arr - mean) / std
            tensor = np.transpose(arr, (2, 0, 1))[None, :, :, :]
        return tensor.astype(np.float32), orig_size

    def _compute_heatmap(
        self,
        aux_tensor: np.ndarray,
        top_idx: int,
        orig_size: tuple[int, int],
        xai_method: str,
    ) -> str | None:
        method = xai_method.lower()
        if method == "none":
            return None

        arr = np.asarray(aux_tensor, dtype=np.float32)
        try:
            # 1) Explicit or auto-detected CNN gradient-free CAM
            if method == "cam" or (
                method == "auto"
                and arr.ndim in (3, 4)
                and self._cam_weights is not None
                and not (arr.ndim == 4 and arr.shape[-1] == arr.shape[-2] and arr.shape[-1] > 32)
            ):
                if self._cam_weights is None:
                    return None
                return compute_gradient_free_cam(
                    feature_map=arr,
                    cam_weights=self._cam_weights,
                    class_index=top_idx,
                    target_size=orig_size,
                    max_size=self._heatmap_max_size,
                )

            # 2) Explicit or auto-detected ViT attention rollout (square N x N attention maps)
            if method == "attention_rollout" or (
                method == "auto" and arr.ndim in (4, 5) and arr.shape[-1] == arr.shape[-2]
            ):
                return compute_vit_attention_rollout(
                    attentions=arr,
                    target_size=orig_size,
                    max_size=self._heatmap_max_size,
                )

            # 3) Explicit or auto-detected ViT final LayerNorm patch tokens (1, N, D)
            if method == "token_norm" or (method == "auto" and arr.ndim == 3):
                return compute_vit_token_cam(
                    patch_tokens=arr,
                    target_size=orig_size,
                    max_size=self._heatmap_max_size,
                )
        except Exception as exc:
            logger.warning("XAI heatmap generation failed (xai_method=%s): %s", method, exc)
        return None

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
        if include_heatmap and len(outputs) >= 2:
            heatmap_url = self._compute_heatmap(
                aux_tensor=outputs[1],
                top_idx=top_idx,
                orig_size=orig_size,
                xai_method=clf.xai_method,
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
