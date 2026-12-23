"""Unit and integration tests for PyTorch Dataset, 4-arch DualOutputClassifier, and ONNX export."""

from __future__ import annotations

import csv
import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

torch = pytest.importorskip("torch")
timm = pytest.importorskip("timm")
onnx = pytest.importorskip("onnx")
onnxruntime = pytest.importorskip("onnxruntime")

from src.classification.dataset import (  # noqa: E402
    IUxRayClassificationDataset,
    compute_pos_weights,
    create_dataloaders,
)
from src.classification.export import (  # noqa: E402
    export_serving_bundle,
    generate_offline_gradcam_data_url,
)
from src.classification.labeler import CANONICAL_LABELS  # noqa: E402
from src.classification.metrics import (  # noqa: E402
    compute_multilabel_metrics,
    optimize_thresholds,
)
from src.classification.models import (  # noqa: E402
    BENCHMARK_ARCHITECTURES,
    build_classifier,
    resolve_architecture,
)
from src.classification.train import TrainConfig, run_benchmark  # noqa: E402
from src.pipeline.onnx_engine import RealInferenceEngine  # noqa: E402


def _create_synthetic_processed_dir(base_dir: Path) -> tuple[Path, Path]:
    img_dir = base_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    data_dir = base_dir / "processed"
    data_dir.mkdir(parents=True, exist_ok=True)

    sample_img_path = img_dir / "sample_0.png"
    for split_idx, split_name in enumerate(("train", "val", "test")):
        rows = []
        for i in range(6):
            img_path = img_dir / f"{split_name}_{i}.png"
            arr = np.full((64, 64, 3), fill_value=(i * 35 + split_idx * 10) % 255, dtype=np.uint8)
            Image.fromarray(arr, mode="RGB").save(img_path)
            if split_idx == 0 and i == 0:
                sample_img_path = img_path

            row: dict[str, str | int] = {
                "uid": f"{split_idx}_{i}",
                "filename": img_path.name,
                "image_path": img_path.as_posix(),
                "projection": "Frontal",
                "findings": "Test findings",
                "impression": "Test impression",
            }
            for c_idx, lbl in enumerate(CANONICAL_LABELS):
                row[lbl] = 1 if (c_idx == (i % 3)) else 0
            # Ensure No Finding consistency when index 8 is hit
            if row["No Finding"] == 1:
                for lbl in CANONICAL_LABELS:
                    if lbl != "No Finding":
                        row[lbl] = 0
            rows.append(row)

        csv_path = data_dir / f"{split_name}.csv"
        with csv_path.open("w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
            writer.writeheader()
            writer.writerows(rows)

    return data_dir, sample_img_path


def test_dataset_and_dataloaders(tmp_path: Path) -> None:
    data_dir, _ = _create_synthetic_processed_dir(tmp_path)
    ds = IUxRayClassificationDataset(data_dir / "train.csv", input_size=(224, 224), is_train=True)
    assert len(ds) == 6

    img_tensor, target = ds[0]
    assert img_tensor.shape == (3, 224, 224)
    assert target.shape == (14,)
    assert target.dtype == torch.float32

    pos_weights = compute_pos_weights(ds)
    assert pos_weights.shape == (14,)
    assert torch.all(pos_weights >= 1.0)
    assert torch.all(pos_weights <= 20.0)

    loaders, _ = create_dataloaders(data_dir=data_dir, batch_size=4, num_workers=0)
    batch_x, batch_y = next(iter(loaders["val"]))
    assert batch_x.shape == (4, 3, 224, 224)
    assert batch_y.shape == (4, 14)


def test_four_architectures_alias_and_dual_outputs() -> None:
    assert len(BENCHMARK_ARCHITECTURES) == 4
    assert resolve_architecture("efficientnet-b4") == "efficientnet_b4"
    assert resolve_architecture("vit") == "vit_base_patch16_224"

    x = torch.randn(1, 3, 224, 224)
    for arch in ("densenet121", "vit_base_patch16_224"):
        model = build_classifier(arch, num_classes=14, pretrained=False).eval()
        with torch.no_grad():
            logits, fmap = model(x)
        cam_w = model.extract_cam_weights()
        assert logits.shape == (1, 14)
        assert fmap.ndim == 4
        assert fmap.shape[0] == 1
        assert cam_w.shape == (14, fmap.shape[1])


def test_metrics_and_threshold_optimization() -> None:
    rng = np.random.default_rng(7)
    y_true = rng.integers(0, 2, size=(40, 14)).astype(np.float32)
    y_prob = np.clip(y_true * 0.7 + rng.uniform(0.0, 0.3, size=(40, 14)), 0.0, 1.0)

    thresholds = optimize_thresholds(y_true, y_prob, CANONICAL_LABELS)
    assert set(thresholds.keys()) == set(CANONICAL_LABELS)

    metrics = compute_multilabel_metrics(y_true, y_prob, CANONICAL_LABELS, thresholds=thresholds)
    assert 0.5 <= float(metrics["macro_auc"]) <= 1.0
    assert 0.0 <= float(metrics["macro_f1"]) <= 1.0


def test_export_onnx_bundle_and_load_with_real_engine(tmp_path: Path) -> None:
    _, sample_img_path = _create_synthetic_processed_dir(tmp_path)
    model = build_classifier("densenet121", num_classes=14, pretrained=False)
    serving_dir = tmp_path / "serving"

    onnx_path = export_serving_bundle(
        model,
        output_dir=serving_dir,
        labels=CANONICAL_LABELS,
        input_size=(224, 224),
        bundle_version="v0.1.0-test",
    )
    assert onnx_path.is_file()
    assert (serving_dir / "classifier" / "cam_weights.npy").is_file()
    assert (serving_dir / "manifest.json").is_file()

    # Verify Backend RealInferenceEngine loads and runs inference + gradient-free CAM seamlessly.
    engine = RealInferenceEngine(bundle_dir=serving_dir, enable_vlm=False)
    engine.load()
    health = engine.health()
    assert health.classifier_ready is True

    buf = io.BytesIO()
    with Image.open(sample_img_path) as img:
        img.save(buf, format="PNG")
    result = engine.predict_classification(buf.getvalue(), include_heatmap=True)
    assert len(result.predictions) == 14
    assert result.heatmap_base64 is not None
    assert result.heatmap_base64.startswith("data:image/png;base64,")

    # Verify offline Grad-CAM evaluation helper also produces a PNG data URL.
    gradcam_url = generate_offline_gradcam_data_url(
        model, sample_img_path, class_index=0, input_size=(224, 224)
    )
    assert gradcam_url.startswith("data:image/png;base64,")


def test_smoke_train_benchmark_and_mlflow_export(tmp_path: Path) -> None:
    data_dir, _ = _create_synthetic_processed_dir(tmp_path)
    cfg = TrainConfig(
        data_dir=data_dir,
        checkpoint_dir=tmp_path / "checkpoints",
        serving_dir=tmp_path / "serving",
        mlflow_tracking_uri=f"sqlite:///{(tmp_path / 'mlflow.db').as_posix()}",
        experiment_name="test-branch1",
        input_size=(224, 224),
        batch_size=4,
        epochs=1,
        num_workers=0,
        pretrained=False,
        max_batches_per_epoch=1,
    )
    results = run_benchmark(
        cfg,
        architectures=("densenet121",),
        benchmark_out=tmp_path / "benchmarks" / "results.json",
        export_winner=True,
    )
    assert len(results) == 1
    assert (tmp_path / "serving" / "classifier" / "model.onnx").is_file()
    assert (tmp_path / "benchmarks" / "results.json").is_file()
