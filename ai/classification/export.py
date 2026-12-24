"""Export trained dual-output classifiers to `artifacts/serving/` and offline Grad-CAM."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import numpy as np
import torch
from PIL import Image

from ai.classification.dataset import IMAGENET_MEAN, IMAGENET_STD, build_transforms
from ai.classification.labeler import CANONICAL_LABELS
from ai.classification.models import DualOutputClassifier
from backend.pipeline.heatmap import compute_gradient_free_cam, heatmap_array_to_data_url


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def export_serving_bundle(
    model: DualOutputClassifier,
    *,
    output_dir: Path = Path("artifacts/serving"),
    labels: Sequence[str] = CANONICAL_LABELS,
    thresholds: dict[str, float] | None = None,
    input_size: tuple[int, int] = (224, 224),
    bundle_version: str = "v1.0.0",
    metrics: dict[str, Any] | None = None,
    opset_version: int = 17,
) -> Path:
    """Export dual-output ONNX classifier, CAM weights, and JSON configs to ``output_dir``."""
    clf_dir = Path(output_dir) / "classifier"
    clf_dir.mkdir(parents=True, exist_ok=True)

    model_cpu = model.to("cpu").eval()
    h, w = int(input_size[0]), int(input_size[1])
    dummy_input = torch.randn(1, 3, h, w, dtype=torch.float32)

    onnx_path = clf_dir / "model.onnx"
    torch.onnx.export(
        model_cpu,
        dummy_input,
        str(onnx_path),
        dynamo=False,
        export_params=True,
        opset_version=opset_version,
        do_constant_folding=True,
        input_names=["input"],
        output_names=["logits", "feature_map"],
        dynamic_axes={
            "input": {0: "batch"},
            "logits": {0: "batch"},
            "feature_map": {0: "batch"},
        },
    )

    cam_weights = model_cpu.extract_cam_weights()
    cam_weights_path = clf_dir / "cam_weights.npy"
    np.save(cam_weights_path, cam_weights)

    label_list = list(labels)
    (clf_dir / "labels.json").write_text(
        json.dumps(label_list, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    thr_payload = {
        lbl: float((thresholds or {}).get(lbl, 0.5))
        for lbl in label_list
    }
    (clf_dir / "thresholds.json").write_text(
        json.dumps(thr_payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    preprocess_payload = {
        "input_size": [h, w],
        "mean": list(IMAGENET_MEAN),
        "std": list(IMAGENET_STD),
        "color_space": "RGB",
        "normalize_mode": "imagenet",
    }
    (clf_dir / "preprocess.json").write_text(
        json.dumps(preprocess_payload, indent=2),
        encoding="utf-8",
    )

    manifest_path = Path(output_dir) / "manifest.json"
    manifest: dict[str, Any] = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    onnx_sha = _sha256_file(onnx_path)
    cam_sha = _sha256_file(cam_weights_path)
    manifest["bundle_version"] = bundle_version
    manifest["classifier"] = {
        "architecture": model_cpu.architecture,
        "runtime": "onnxruntime",
        "xai_method": "cam",
        "sha256": onnx_sha,
        "cam_weights_shape": list(cam_weights.shape),
        "metrics": metrics or {},
    }
    checksums = manifest.get("checksums") or {}
    checksums["classifier/model.onnx"] = onnx_sha
    checksums["classifier/cam_weights.npy"] = cam_sha
    manifest["checksums"] = checksums
    manifest_path.write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return onnx_path


def generate_offline_gradcam_data_url(
    model: DualOutputClassifier,
    image_path: Path,
    *,
    class_index: int,
    input_size: tuple[int, int] = (224, 224),
    max_size: int = 512,
) -> str:
    """Compute offline Grad-CAM (via ``pytorch_grad_cam`` when available) for report figures."""
    model_eval = model.to("cpu").eval()
    transform = build_transforms(input_size=input_size, is_train=False)
    with Image.open(image_path) as img:
        orig_size = img.size
        rgb = img.convert("RGB")
        tensor = transform(rgb).unsqueeze(0)

    # Try gradient-based Grad-CAM for CNN backbones; fall back to gradient-free CAM for ViT.
    if not model_eval.architecture.startswith("vit"):
        try:
            from pytorch_grad_cam import GradCAM
            from pytorch_grad_cam.utils.model_targets import ClassifierOutputTarget

            class _LogitsOnly(torch.nn.Module):
                def __init__(self, inner: DualOutputClassifier) -> None:
                    super().__init__()
                    self.inner = inner

                def forward(self, x: torch.Tensor) -> torch.Tensor:
                    logits, _ = self.inner(x)
                    return logits

            target_layers = [
                m for m in model_eval.backbone.modules() if isinstance(m, torch.nn.Conv2d)
            ][-1:]
            if target_layers:
                wrapped = _LogitsOnly(model_eval)
                with GradCAM(model=wrapped, target_layers=target_layers) as cam:
                    grayscale_cam = cam(
                        input_tensor=tensor,
                        targets=[ClassifierOutputTarget(class_index)],
                    )[0]
                return heatmap_array_to_data_url(
                    grayscale_cam,
                    target_size=orig_size,
                    max_size=max_size,
                )
        except Exception:
            pass

    with torch.no_grad():
        _, feature_map = model_eval(tensor)
    cam_weights = model_eval.extract_cam_weights()
    return compute_gradient_free_cam(
        feature_map=feature_map.numpy(),
        cam_weights=cam_weights,
        class_index=class_index,
        target_size=orig_size,
        max_size=max_size,
    )
