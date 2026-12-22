import argparse
import hashlib
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml


@dataclass
class ClassifierBundle:
    model_path: Path
    labels: list[str]
    thresholds: dict[str, float]
    preprocess: dict[str, Any]
    cam_weights_path: Path | None = None
    architecture: str = "unknown"
    runtime: str = "onnxruntime"
    xai_method: str = "auto"


@dataclass
class VlmBundle:
    model_dir: Path
    generation_config: dict[str, Any]
    prompt_template: str
    model_name: str = "unknown-vlm"
    runtime: str = "openai-compatible"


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


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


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
            "normalize_mode": "imagenet",
        }
        clf_meta = manifest.get("classifier", {})
        classifier_bundle = ClassifierBundle(
            model_path=onnx_path,
            labels=[str(lbl) for lbl in labels],
            thresholds={str(k): float(v) for k, v in thresholds.items()},
            preprocess=preprocess,
            cam_weights_path=cam_weights_path if cam_weights_path.exists() else None,
            architecture=str(clf_meta.get("architecture", "densenet121")),
            runtime=str(clf_meta.get("runtime", "onnxruntime")),
            xai_method=str(clf_meta.get("xai_method", "auto")),
        )

    vlm_bundle: VlmBundle | None = None
    vlm_dir = bundle_dir / "vlm"
    model_4bit_dir = vlm_dir / "model_4bit"
    gen_cfg_path = vlm_dir / "generation_config.json"
    prompt_path = vlm_dir / "prompt_template.txt"
    if model_4bit_dir.exists() or gen_cfg_path.exists() or prompt_path.exists():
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
            runtime=str(vlm_meta.get("runtime", "openai-compatible")),
        )

    return ModelBundle(
        bundle_dir=bundle_dir,
        bundle_version=bundle_version,
        manifest=manifest,
        classifier=classifier_bundle,
        vlm=vlm_bundle,
    )


def verify_bundle_checksums(bundle: ModelBundle) -> list[str]:
    """Verify SHA-256 checksums declared in `manifest.json["checksums"]`.

    Returns a list of error strings (empty list means all declared checksums match).
    """
    checksums = bundle.manifest.get("checksums") or {}
    if not isinstance(checksums, dict):
        return ["manifest.json 'checksums' must be an object mapping relative paths to sha256."]

    errors: list[str] = []
    for rel_path, expected in checksums.items():
        target = (bundle.bundle_dir / rel_path).resolve()
        if not target.exists():
            errors.append(f"Missing file for checksum verification: {rel_path}")
            continue
        actual = _sha256_file(target)
        expected_norm = str(expected).lower().removeprefix("sha256:").strip()
        if actual.lower() != expected_norm:
            errors.append(
                f"Checksum mismatch for {rel_path}: expected {expected_norm[:12]}..., "
                f"got {actual[:12]}..."
            )
    return errors


def validate_bundle_against_catalog(
    bundle: ModelBundle,
    catalog_labels: set[str],
) -> dict[str, Any]:
    """Validate model bundle readiness and label compatibility against MOH catalog."""
    errors: list[str] = []
    warnings: list[str] = []

    if bundle.classifier is None:
        errors.append("Missing classifier/model.onnx in bundle.")
    else:
        clf = bundle.classifier
        if not clf.labels:
            errors.append("classifier/labels.json is empty or missing.")
        missing_thresholds = [lbl for lbl in clf.labels if lbl not in clf.thresholds]
        if missing_thresholds:
            warnings.append(
                f"Missing thresholds (will default to 0.50): {', '.join(missing_thresholds)}"
            )
        unknown_labels = [lbl for lbl in clf.labels if lbl not in catalog_labels]
        if unknown_labels:
            warnings.append(
                f"Labels not found in moh_catalog.yaml: {', '.join(unknown_labels)}"
            )
        if clf.xai_method == "cam" and clf.cam_weights_path is None:
            warnings.append(
                "xai_method='cam' declared but classifier/cam_weights.npy is missing."
            )

    errors.extend(verify_bundle_checksums(bundle))

    return {
        "valid": len(errors) == 0,
        "bundle_version": bundle.bundle_version,
        "has_classifier": bundle.classifier is not None,
        "has_vlm": bundle.vlm is not None,
        "errors": errors,
        "warnings": warnings,
    }


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate an AI serving model bundle against Backend & MOH catalog contracts."
    )
    parser.add_argument(
        "--validate",
        required=True,
        help="Path to the model bundle directory (e.g., ./artifacts/serving)",
    )
    parser.add_argument(
        "--catalog",
        default="./configs/moh_catalog.yaml",
        help="Path to MOH catalog YAML (default: ./configs/moh_catalog.yaml)",
    )
    args = parser.parse_args(argv)

    bundle = load_model_bundle(Path(args.validate).resolve())
    with Path(args.catalog).open("r", encoding="utf-8") as fh:
        raw_catalog = yaml.safe_load(fh)
    catalog_labels = {entry["ai_label"] for entry in raw_catalog.get("pathologies", [])}

    report = validate_bundle_against_catalog(bundle, catalog_labels)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["valid"] else 1


if __name__ == "__main__":
    sys.exit(_main())
