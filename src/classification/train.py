"""Training, MLflow logging, and 4-model benchmark runner for IU X-Ray (Branch 1 / CLO1)."""

from __future__ import annotations

import argparse
import json
import os
import random
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn

from src.classification.dataset import create_dataloaders
from src.classification.export import export_serving_bundle
from src.classification.labeler import CANONICAL_LABELS
from src.classification.metrics import compute_multilabel_metrics, optimize_thresholds
from src.classification.models import (
    BENCHMARK_ARCHITECTURES,
    build_classifier,
    resolve_architecture,
)

os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")
os.environ.setdefault("MLFLOW_ALLOW_FILE_STORE", "true")
import mlflow  # noqa: E402


@dataclass(frozen=True)
class TrainConfig:
    architecture: str = "densenet121"
    data_dir: Path = Path("data/processed")
    checkpoint_dir: Path = Path("artifacts/checkpoints")
    serving_dir: Path = Path("artifacts/serving")
    mlflow_tracking_uri: str = "sqlite:///artifacts/mlflow.db"
    experiment_name: str = "cxr-moh-branch1-classification"
    input_size: tuple[int, int] = (224, 224)
    batch_size: int = 32
    epochs: int = 12
    lr: float = 1e-4
    weight_decay: float = 1e-4
    num_workers: int = 2
    patience: int = 4
    seed: int = 42
    pretrained: bool = True
    export_bundle: bool = False
    max_batches_per_epoch: int | None = None


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


@torch.no_grad()
def predict_loader(
    model: nn.Module,
    loader: torch.utils.data.DataLoader[tuple[torch.Tensor, torch.Tensor]],
    device: torch.device,
    criterion: nn.Module,
    *,
    max_batches: int | None = None,
) -> tuple[float, np.ndarray, np.ndarray]:
    """Evaluate model over a DataLoader and return ``(mean_loss, y_true, y_prob)``."""
    model.eval()
    total_loss = 0.0
    total_items = 0
    all_targets: list[np.ndarray] = []
    all_probs: list[np.ndarray] = []

    for step, (images, targets) in enumerate(loader):
        if max_batches is not None and step >= max_batches:
            break
        images = images.to(device, non_blocking=True)
        targets = targets.to(device, non_blocking=True)
        logits, _ = model(images)
        loss = criterion(logits, targets)

        batch_n = images.size(0)
        total_loss += float(loss.item()) * batch_n
        total_items += batch_n
        all_targets.append(targets.cpu().numpy())
        all_probs.append(torch.sigmoid(logits).cpu().numpy())

    mean_loss = total_loss / max(total_items, 1)
    y_true = np.concatenate(all_targets, axis=0) if all_targets else np.zeros((0, 14))
    y_prob = np.concatenate(all_probs, axis=0) if all_probs else np.zeros((0, 14))
    return mean_loss, y_true, y_prob


def train_one_epoch(
    model: nn.Module,
    loader: torch.utils.data.DataLoader[tuple[torch.Tensor, torch.Tensor]],
    device: torch.device,
    criterion: nn.Module,
    optimizer: torch.optim.Optimizer,
    scaler: torch.amp.GradScaler | None,
    *,
    max_batches: int | None = None,
) -> float:
    """Run one training epoch and return mean training loss."""
    model.train()
    total_loss = 0.0
    total_items = 0
    use_amp = scaler is not None and device.type == "cuda"

    for step, (images, targets) in enumerate(loader):
        if max_batches is not None and step >= max_batches:
            break
        images = images.to(device, non_blocking=True)
        targets = targets.to(device, non_blocking=True)
        optimizer.zero_grad(set_to_none=True)

        with torch.amp.autocast(device_type=device.type, enabled=use_amp):
            logits, _ = model(images)
            loss = criterion(logits, targets)

        if use_amp and scaler is not None:
            scaler.scale(loss).backward()
            scaler.step(optimizer)
            scaler.update()
        else:
            loss.backward()
            optimizer.step()

        batch_n = images.size(0)
        total_loss += float(loss.item()) * batch_n
        total_items += batch_n

    return total_loss / max(total_items, 1)


def train_single_model(cfg: TrainConfig) -> dict[str, Any]:
    """Train, validate, test, and MLflow-log one classifier architecture."""
    set_seed(cfg.seed)
    canonical_arch = resolve_architecture(cfg.architecture)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    loaders, pos_weights = create_dataloaders(
        data_dir=cfg.data_dir,
        input_size=cfg.input_size,
        batch_size=cfg.batch_size,
        num_workers=cfg.num_workers,
        labels=CANONICAL_LABELS,
        pin_memory=(device.type == "cuda"),
    )

    model = build_classifier(
        canonical_arch,
        num_classes=len(CANONICAL_LABELS),
        pretrained=cfg.pretrained,
    ).to(device)

    criterion = nn.BCEWithLogitsLoss(pos_weight=pos_weights.to(device))
    optimizer = torch.optim.AdamW(model.parameters(), lr=cfg.lr, weight_decay=cfg.weight_decay)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(cfg.epochs, 1))
    scaler = torch.amp.GradScaler("cuda") if device.type == "cuda" else None

    ckpt_dir = cfg.checkpoint_dir / f"{canonical_arch}_{cfg.input_size[0]}"
    ckpt_dir.mkdir(parents=True, exist_ok=True)
    best_ckpt_path = ckpt_dir / "best.pt"
    if cfg.mlflow_tracking_uri.startswith("sqlite:///"):
        db_part = cfg.mlflow_tracking_uri[len("sqlite:///") :]
        Path(db_part).parent.mkdir(parents=True, exist_ok=True)

    mlflow.set_tracking_uri(cfg.mlflow_tracking_uri)
    mlflow.set_experiment(cfg.experiment_name)

    best_val_auc = -1.0
    best_epoch = 0
    epochs_no_improve = 0
    t_start = time.perf_counter()

    with mlflow.start_run(run_name=f"{canonical_arch}-{cfg.input_size[0]}"):
        mlflow.log_params(
            {
                "architecture": canonical_arch,
                "input_size": f"{cfg.input_size[0]}x{cfg.input_size[1]}",
                "batch_size": cfg.batch_size,
                "epochs": cfg.epochs,
                "lr": cfg.lr,
                "weight_decay": cfg.weight_decay,
                "pretrained": cfg.pretrained,
                "seed": cfg.seed,
                "device": str(device),
            }
        )

        for epoch in range(1, cfg.epochs + 1):
            train_loss = train_one_epoch(
                model,
                loaders["train"],
                device,
                criterion,
                optimizer,
                scaler,
                max_batches=cfg.max_batches_per_epoch,
            )
            scheduler.step()

            val_loss, y_val_true, y_val_prob = predict_loader(
                model,
                loaders["val"],
                device,
                criterion,
                max_batches=cfg.max_batches_per_epoch,
            )
            val_metrics = compute_multilabel_metrics(y_val_true, y_val_prob, CANONICAL_LABELS)
            val_auc = float(val_metrics["macro_auc"])

            mlflow.log_metrics(
                {
                    "train_loss": train_loss,
                    "val_loss": val_loss,
                    "val_macro_auc": val_auc,
                    "val_macro_f1_05": float(val_metrics["macro_f1"]),
                },
                step=epoch,
            )

            if val_auc > best_val_auc:
                best_val_auc = val_auc
                best_epoch = epoch
                epochs_no_improve = 0
                torch.save(
                    {
                        "architecture": canonical_arch,
                        "input_size": list(cfg.input_size),
                        "state_dict": model.state_dict(),
                        "val_macro_auc": best_val_auc,
                        "epoch": epoch,
                    },
                    best_ckpt_path,
                )
            else:
                epochs_no_improve += 1
                if epochs_no_improve >= cfg.patience:
                    break

        checkpoint = torch.load(best_ckpt_path, map_location=device, weights_only=True)
        model.load_state_dict(checkpoint["state_dict"])

        _, y_val_true, y_val_prob = predict_loader(
            model, loaders["val"], device, criterion, max_batches=cfg.max_batches_per_epoch
        )
        thresholds = optimize_thresholds(y_val_true, y_val_prob, CANONICAL_LABELS)

        test_loss, y_test_true, y_test_prob = predict_loader(
            model, loaders["test"], device, criterion, max_batches=cfg.max_batches_per_epoch
        )
        test_metrics = compute_multilabel_metrics(
            y_test_true, y_test_prob, CANONICAL_LABELS, thresholds=thresholds
        )

        mlflow.log_metrics(
            {
                "best_epoch": best_epoch,
                "best_val_macro_auc": best_val_auc,
                "test_loss": test_loss,
                "test_macro_auc": float(test_metrics["macro_auc"]),
                "test_macro_f1": float(test_metrics["macro_f1"]),
            }
        )
        mlflow.log_dict(thresholds, "thresholds.json")
        mlflow.log_dict(test_metrics, "test_metrics.json")

        if cfg.export_bundle:
            export_serving_bundle(
                model,
                output_dir=cfg.serving_dir,
                labels=CANONICAL_LABELS,
                thresholds=thresholds,
                input_size=cfg.input_size,
                bundle_version=f"v1.0.0-{canonical_arch}",
                metrics={
                    "val_macro_auc": best_val_auc,
                    "test_macro_auc": test_metrics["macro_auc"],
                    "test_macro_f1": test_metrics["macro_f1"],
                },
            )

    elapsed_s = round(time.perf_counter() - t_start, 2)
    return {
        "architecture": canonical_arch,
        "input_size": list(cfg.input_size),
        "best_epoch": best_epoch,
        "val_macro_auc": best_val_auc,
        "test_macro_auc": test_metrics["macro_auc"],
        "test_macro_f1": test_metrics["macro_f1"],
        "per_class_auc": test_metrics["per_class_auc"],
        "per_class_f1": test_metrics["per_class_f1"],
        "thresholds": thresholds,
        "checkpoint_path": best_ckpt_path.as_posix(),
        "elapsed_s": elapsed_s,
    }


def run_benchmark(
    base_cfg: TrainConfig,
    *,
    architectures: tuple[str, ...] = BENCHMARK_ARCHITECTURES,
    benchmark_out: Path = Path("artifacts/benchmarks/classification_benchmark.json"),
    export_winner: bool = True,
) -> list[dict[str, Any]]:
    """Train and benchmark all 4 architectures and optionally export the top Test AUC model."""
    results: list[dict[str, Any]] = []
    for arch in architectures:
        run_cfg = TrainConfig(
            architecture=arch,
            data_dir=base_cfg.data_dir,
            checkpoint_dir=base_cfg.checkpoint_dir,
            serving_dir=base_cfg.serving_dir,
            mlflow_tracking_uri=base_cfg.mlflow_tracking_uri,
            experiment_name=base_cfg.experiment_name,
            input_size=base_cfg.input_size,
            batch_size=base_cfg.batch_size,
            epochs=base_cfg.epochs,
            lr=base_cfg.lr,
            weight_decay=base_cfg.weight_decay,
            num_workers=base_cfg.num_workers,
            patience=base_cfg.patience,
            seed=base_cfg.seed,
            pretrained=base_cfg.pretrained,
            export_bundle=False,
            max_batches_per_epoch=base_cfg.max_batches_per_epoch,
        )
        results.append(train_single_model(run_cfg))

    results.sort(key=lambda r: float(r["test_macro_auc"]), reverse=True)
    benchmark_out.parent.mkdir(parents=True, exist_ok=True)
    benchmark_out.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")

    if export_winner and results:
        winner = results[0]
        model = build_classifier(
            winner["architecture"],
            num_classes=len(CANONICAL_LABELS),
            pretrained=False,
        )
        ckpt = torch.load(winner["checkpoint_path"], map_location="cpu", weights_only=True)
        model.load_state_dict(ckpt["state_dict"])
        export_serving_bundle(
            model,
            output_dir=base_cfg.serving_dir,
            labels=CANONICAL_LABELS,
            thresholds=winner["thresholds"],
            input_size=tuple(winner["input_size"]),
            bundle_version=f"v1.0.0-{winner['architecture']}",
            metrics={
                "val_macro_auc": winner["val_macro_auc"],
                "test_macro_auc": winner["test_macro_auc"],
                "test_macro_f1": winner["test_macro_f1"],
            },
        )
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Train & benchmark IU X-Ray classifiers.")
    parser.add_argument("--arch", type=str, default="densenet121")
    parser.add_argument("--benchmark", action="store_true", help="Run all 4 architectures.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/processed"))
    parser.add_argument("--serving-dir", type=Path, default=Path("artifacts/serving"))
    parser.add_argument("--input-size", type=int, default=224)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--num-workers", type=int, default=2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--no-pretrained", action="store_true")
    parser.add_argument("--export", action="store_true")
    args = parser.parse_args()

    cfg = TrainConfig(
        architecture=args.arch,
        data_dir=args.data_dir,
        serving_dir=args.serving_dir,
        input_size=(args.input_size, args.input_size),
        batch_size=args.batch_size,
        epochs=args.epochs,
        lr=args.lr,
        num_workers=args.num_workers,
        seed=args.seed,
        pretrained=not args.no_pretrained,
        export_bundle=args.export,
    )

    if args.benchmark:
        summary = run_benchmark(cfg, export_winner=args.export)
    else:
        summary = train_single_model(cfg)
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
