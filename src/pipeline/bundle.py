import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class ClassifierBundle:
    model_path: Path
    labels: list[str]
    thresholds: dict[str, float]
    preprocess: dict[str, Any]
    cam_weights_path: Path | None = None
    architecture: str = "unknown"
    runtime: str = "onnxruntime"


@dataclass
class VlmBundle:
    model_dir: Path
    generation_config: dict[str, Any]
    prompt_template: str
    model_name: str = "unknown-vlm"
    runtime: str = "transformers"


@dataclass
class ModelBundle:
    bundle_dir: Path
    bundle_version: str
    manifest: dict[str, Any] = field(default_factory=dict)
    classifier: ClassifierBundle | None = None
    vlm: VlmBundle | None = None


def _read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_model_bundle(bundle_dir: Path) -> ModelBundle:
    """Inspect and load metadata for `artifacts/serving/` bundle (docs/spec.md Section 3.1)."""
    if not bundle_dir.exists():
        raise FileNotFoundError(f"Model bundle directory not found: {bundle_dir}")

    manifest_path = bundle_dir / "manifest.json"
    manifest = _read_json(manifest_path) if manifest_path.exists() else {}
    bundle_version = str(manifest.get("bundle_version", "v0.0.0-local"))

    classifier_bundle: ClassifierBundle | None = None
    clf_dir = bundle_dir / "classifier"
    onnx_path = clf_dir / "model.onnx"
    if onnx_path.exists():
        labels_path = clf_dir / "labels.json"
        thresholds_path = clf_dir / "thresholds.json"
        preprocess_path = clf_dir / "preprocess.json"
        cam_weights_path = clf_dir / "cam_weights.npy"

        labels_raw = _read_json(labels_path) if labels_path.exists() else []
        labels = (
            labels_raw
            if isinstance(labels_raw, list)
            else list(labels_raw.get("labels", []))
        )
        thresholds = _read_json(thresholds_path) if thresholds_path.exists() else {}
        preprocess = _read_json(preprocess_path) if preprocess_path.exists() else {
            "input_size": [224, 224],
            "mean": [0.485, 0.456, 0.406],
            "std": [0.229, 0.224, 0.225],
            "color_space": "RGB",
        }
        clf_meta = manifest.get("classifier", {})
        classifier_bundle = ClassifierBundle(
            model_path=onnx_path,
            labels=labels,
            thresholds={str(k): float(v) for k, v in thresholds.items()},
            preprocess=preprocess,
            cam_weights_path=cam_weights_path if cam_weights_path.exists() else None,
            architecture=str(clf_meta.get("architecture", "densenet121")),
            runtime=str(clf_meta.get("runtime", "onnxruntime")),
        )

    vlm_bundle: VlmBundle | None = None
    vlm_dir = bundle_dir / "vlm"
    model_4bit_dir = vlm_dir / "model_4bit"
    if model_4bit_dir.exists():
        gen_cfg_path = vlm_dir / "generation_config.json"
        prompt_path = vlm_dir / "prompt_template.txt"
        gen_cfg = _read_json(gen_cfg_path) if gen_cfg_path.exists() else {"max_new_tokens": 256}
        prompt_template = (
            prompt_path.read_text(encoding="utf-8")
            if prompt_path.exists()
            else "Describe findings and impression for this chest X-ray. Hints: {classifier_hints}"
        )
        vlm_meta = manifest.get("vlm", {})
        vlm_bundle = VlmBundle(
            model_dir=model_4bit_dir,
            generation_config=gen_cfg,
            prompt_template=prompt_template,
            model_name=str(vlm_meta.get("model_name", "InternVL2.5-1B-LoRA-4bit")),
            runtime=str(vlm_meta.get("runtime", "mlc-llm")),
        )

    return ModelBundle(
        bundle_dir=bundle_dir,
        bundle_version=bundle_version,
        manifest=manifest,
        classifier=classifier_bundle,
        vlm=vlm_bundle,
    )
