"""Unified 4-architecture classifier factory with dual-output CAM support."""

from __future__ import annotations

import math

import numpy as np
import timm
import torch
import torch.nn as nn

ARCHITECTURE_ALIASES: dict[str, str] = {
    "densenet121": "densenet121",
    "resnet50": "resnet50",
    "efficientnet_b4": "efficientnet_b4",
    "efficientnet-b4": "efficientnet_b4",
    "vit": "vit_base_patch16_224",
    "vit_base_patch16_224": "vit_base_patch16_224",
}

BENCHMARK_ARCHITECTURES: tuple[str, ...] = (
    "densenet121",
    "resnet50",
    "efficientnet_b4",
    "vit_base_patch16_224",
)


def resolve_architecture(name: str) -> str:
    """Resolve friendly architecture alias to canonical ``timm`` model name."""
    key = name.strip().lower()
    if key not in ARCHITECTURE_ALIASES:
        raise ValueError(
            f"Unsupported architecture '{name}'. Supported: {sorted(ARCHITECTURE_ALIASES)}"
        )


        
    return ARCHITECTURE_ALIASES[key]


class DualOutputClassifier(nn.Module):
    """Wraps a ``timm`` classifier to output ``(logits, spatial_feature_map)`` uniformly."""

    def __init__(self, architecture: str, backbone: nn.Module) -> None:
        super().__init__()
        self.architecture = architecture
        self.backbone = backbone

    def forward(self, x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        features = self.backbone.forward_features(x)
        logits = self.backbone.forward_head(features)

        if features.ndim == 3:
            # ViT token sequence: (B, 1 + H*W, C) -> spatial patch map (B, C, H, W).
            patch_tokens = features[:, 1:, :]
            batch_size, num_tokens, channels = patch_tokens.shape
            side = int(math.isqrt(num_tokens))
            if side * side != num_tokens:
                raise ValueError(
                    f"Cannot reshape {num_tokens} ViT patch tokens into a square spatial map."
                )
            feature_map = patch_tokens.transpose(1, 2).reshape(batch_size, channels, side, side)
        else:
            feature_map = features

        return logits, feature_map

    def extract_cam_weights(self) -> np.ndarray:
        """Extract ``(num_classes, C)`` linear head weights for gradient-free CAM."""
        head = self.backbone.get_classifier()
        weight = getattr(head, "weight", None)
        if weight is None:
            raise RuntimeError(
                f"Classifier head for '{self.architecture}' has no linear weight matrix."
            )
        return weight.detach().cpu().numpy().astype(np.float32)


def build_classifier(
    architecture: str,
    *,
    num_classes: int = 14,
    pretrained: bool = True,
) -> DualOutputClassifier:
    """Create a ``DualOutputClassifier`` for any of the 4 benchmark architectures."""
    canonical_arch = resolve_architecture(architecture)
    backbone = timm.create_model(
        canonical_arch,
        pretrained=pretrained,
        num_classes=num_classes,
    )
    return DualOutputClassifier(architecture=canonical_arch, backbone=backbone)
