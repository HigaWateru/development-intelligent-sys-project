"""PyTorch Dataset and DataLoader utilities for IU X-Ray 14-label classification."""

from __future__ import annotations

import csv
from pathlib import Path

import torch
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms

from src.classification.labeler import CANONICAL_LABELS

IMAGENET_MEAN: tuple[float, float, float] = (0.485, 0.456, 0.406)
IMAGENET_STD: tuple[float, float, float] = (0.229, 0.224, 0.225)


def build_transforms(
    input_size: tuple[int, int] = (224, 224),
    *,
    is_train: bool = False,
) -> transforms.Compose:
    """Build deterministic or augmented RGB image transforms matching Backend preprocessing."""
    h, w = int(input_size[0]), int(input_size[1])
    ops: list[object] = [transforms.Resize((h, w))]
    if is_train:
        ops.extend(
            [
                transforms.RandomHorizontalFlip(p=0.5),
                transforms.RandomRotation(degrees=7),
                transforms.ColorJitter(brightness=0.10, contrast=0.10),
            ]
        )
    ops.extend(
        [
            transforms.ToTensor(),
            transforms.Normalize(mean=list(IMAGENET_MEAN), std=list(IMAGENET_STD)),
        ]
    )
    return transforms.Compose(ops)


class IUxRayClassificationDataset(Dataset[tuple[torch.Tensor, torch.Tensor]]):
    """Multi-label Chest X-Ray dataset reading ``data/processed/{train,val,test}.csv``."""

    def __init__(
        self,
        csv_path: Path,
        *,
        labels: tuple[str, ...] = CANONICAL_LABELS,
        input_size: tuple[int, int] = (224, 224),
        is_train: bool = False,
        transform: transforms.Compose | None = None,
        root_dir: Path | None = None,
    ) -> None:
        self.csv_path = Path(csv_path)
        self.labels = tuple(labels)
        self.root_dir = Path(root_dir) if root_dir is not None else Path(".")
        self.transform = transform or build_transforms(input_size=input_size, is_train=is_train)

        self.samples: list[tuple[Path, list[float], str]] = []
        with self.csv_path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            if reader.fieldnames is None:
                raise ValueError(f"Empty CSV file: {self.csv_path}")
            missing_cols = [lbl for lbl in self.labels if lbl not in reader.fieldnames]
            if missing_cols:
                raise ValueError(f"Missing label columns in {self.csv_path}: {missing_cols}")

            for row in reader:
                img_path = Path(row["image_path"])
                if not img_path.is_absolute() and not img_path.exists():
                    img_path = self.root_dir / img_path
                target = [float(int(row[lbl])) for lbl in self.labels]
                self.samples.append((img_path, target, str(row["uid"])))

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, index: int) -> tuple[torch.Tensor, torch.Tensor]:
        img_path, target, _ = self.samples[index]
        with Image.open(img_path) as img:
            rgb = img.convert("RGB")
            tensor = self.transform(rgb)
        return tensor, torch.tensor(target, dtype=torch.float32)

    def target_matrix(self) -> torch.Tensor:
        """Return all ground-truth binary targets as a ``(N, num_classes)`` float32 tensor."""
        return torch.tensor([target for _, target, _ in self.samples], dtype=torch.float32)


def compute_pos_weights(
    dataset: IUxRayClassificationDataset,
    *,
    min_weight: float = 1.0,
    max_weight: float = 20.0,
) -> torch.Tensor:
    """Compute clipped ``neg / pos`` class weights for ``BCEWithLogitsLoss``."""
    targets = dataset.target_matrix()
    pos = targets.sum(dim=0)
    neg = float(targets.shape[0]) - pos
    weights = neg / torch.clamp(pos, min=1.0)
    return torch.clamp(weights, min=min_weight, max=max_weight)


def create_dataloaders(
    *,
    data_dir: Path = Path("data/processed"),
    input_size: tuple[int, int] = (224, 224),
    batch_size: int = 32,
    num_workers: int = 2,
    labels: tuple[str, ...] = CANONICAL_LABELS,
    pin_memory: bool = False,
) -> tuple[dict[str, DataLoader[tuple[torch.Tensor, torch.Tensor]]], torch.Tensor]:
    """Create train/val/test DataLoaders and train positive-class weights."""
    datasets = {
        split: IUxRayClassificationDataset(
            data_dir / f"{split}.csv",
            labels=labels,
            input_size=input_size,
            is_train=(split == "train"),
        )
        for split in ("train", "val", "test")
    }
    pos_weights = compute_pos_weights(datasets["train"])

    loaders = {
        split: DataLoader(
            ds,
            batch_size=batch_size,
            shuffle=(split == "train"),
            num_workers=num_workers,
            pin_memory=pin_memory,
            drop_last=False,
        )
        for split, ds in datasets.items()
    }
    return loaders, pos_weights
