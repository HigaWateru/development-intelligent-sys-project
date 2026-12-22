import base64
import io

import numpy as np
from PIL import Image


def _apply_jet_colormap(heatmap_01: np.ndarray) -> np.ndarray:
    """Apply a smooth Jet-like colormap to a 2D float array in [0, 1] -> RGB uint8."""
    v = np.clip(heatmap_01, 0.0, 1.0)
    r = np.clip(1.5 - np.abs(4.0 * v - 3.0), 0.0, 1.0)
    g = np.clip(1.5 - np.abs(4.0 * v - 2.0), 0.0, 1.0)
    b = np.clip(1.5 - np.abs(4.0 * v - 1.0), 0.0, 1.0)
    rgb = np.stack([r, g, b], axis=-1)
    return (rgb * 255.0).astype(np.uint8)


def _resize_to_max(img: Image.Image, max_size: int) -> Image.Image:
    w, h = img.size
    if max(w, h) <= max_size:
        return img
    scale = max_size / float(max(w, h))
    new_size = (max(1, int(round(w * scale))), max(1, int(round(h * scale))))
    return img.resize(new_size, Image.Resampling.BILINEAR)


def heatmap_array_to_data_url(
    cam: np.ndarray,
    target_size: tuple[int, int] = (512, 512),
    max_size: int = 512,
    alpha_scale: float = 0.85,
) -> str:
    """Convert a 2D CAM activation array to a transparent RGBA PNG data URL.

    Caps resolution at `max_size` so high-resolution DICOMs never bloat SSE payloads.
    """
    arr = np.asarray(cam, dtype=np.float32)
    arr = np.maximum(arr, 0.0)
    peak = float(arr.max())
    if peak > 1e-6:
        arr = arr / peak

    rgb = _apply_jet_colormap(arr)
    # Alpha scales smoothly with activation so background stays transparent on overlay canvas.
    alpha = np.clip(arr * 255.0 * alpha_scale, 0.0, 255.0).astype(np.uint8)
    rgba = np.dstack([rgb, alpha])

    img = Image.fromarray(rgba, mode="RGBA")
    if img.size != target_size:
        img = img.resize(target_size, Image.Resampling.BILINEAR)
    img = _resize_to_max(img, max_size=max_size)

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def compute_gradient_free_cam(
    feature_map: np.ndarray,
    cam_weights: np.ndarray,
    class_index: int,
    target_size: tuple[int, int],
    max_size: int = 512,
) -> str:
    """Compute gradient-free Class Activation Map from ONNX dual-output tensors.

    Args:
        feature_map: Tensor of shape (1, C, H, W) or (C, H, W) from the last conv layer.
        cam_weights: Classifier linear weights of shape (num_classes, C).
        class_index: Index of the target pathology class.
        target_size: Desired (width, height) before max_size cap.
        max_size: Maximum output edge in pixels.
    """
    fmap = np.asarray(feature_map, dtype=np.float32)
    if fmap.ndim == 4:
        fmap = fmap[0]
    weights = np.asarray(cam_weights, dtype=np.float32)[class_index]
    cam = np.tensordot(weights, fmap, axes=([0], [0]))  # (H, W)
    return heatmap_array_to_data_url(cam, target_size=target_size, max_size=max_size)


def generate_mock_cam(
    seed: int,
    target_size: tuple[int, int] = (512, 512),
    max_size: int = 512,
) -> str:
    """Generate a realistic bilateral thoracic Gaussian activation map for mock mode."""
    rng = np.random.default_rng(seed)
    h, w = 64, 64
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32) / 63.0

    # Primary focus over cardiac / lower thoracic silhouette
    cy1 = float(rng.uniform(0.45, 0.65))
    cx1 = float(rng.uniform(0.42, 0.60))
    sy1 = float(rng.uniform(0.11, 0.17))
    sx1 = float(rng.uniform(0.10, 0.16))
    cam = np.exp(-(((xx - cx1) ** 2) / (2 * sx1**2) + ((yy - cy1) ** 2) / (2 * sy1**2)))

    # Secondary subtle focus (e.g., costophrenic angle)
    cy2 = float(rng.uniform(0.62, 0.78))
    cx2 = float(rng.choice([0.30, 0.70]) + rng.uniform(-0.06, 0.06))
    cam += 0.65 * np.exp(-(((xx - cx2) ** 2) / (2 * 0.09**2) + ((yy - cy2) ** 2) / (2 * 0.09**2)))

    return heatmap_array_to_data_url(cam, target_size=target_size, max_size=max_size)


def compute_vit_attention_rollout(
    attentions: np.ndarray,
    target_size: tuple[int, int],
    max_size: int = 512,
) -> str:
    """Compute ViT Attention Rollout heatmap from self-attention weights.

    Supports:
      - Single-layer attention: (1, num_heads, N, N) or (num_heads, N, N)
      - Multi-layer attention:  (1, L, num_heads, N, N) or (L, num_heads, N, N)
    where N = 1 + g*g (CLS token + square patch grid).
    """
    arr = np.asarray(attentions, dtype=np.float32)
    if arr.ndim == 5:
        arr = arr[0]  # (L, H, N, N)
    elif arr.ndim == 4:
        # Either (1, H, N, N) or (L, H, N, N)
        if arr.shape[0] == 1:
            arr = arr  # keep as 1-layer (1, H, N, N)
        # else already (L, H, N, N)
    elif arr.ndim == 3:
        arr = arr[None, :, :, :]  # (1, H, N, N)
    else:
        raise ValueError(f"Unsupported ViT attention tensor shape: {arr.shape}")

    num_tokens = arr.shape[-1]
    eye = np.eye(num_tokens, dtype=np.float32)
    rollout = eye.copy()

    for layer_attn in arr:
        # Average across attention heads and add residual connection
        attn_mean = layer_attn.mean(axis=0)  # (N, N)
        attn_res = attn_mean + eye
        row_sums = attn_res.sum(axis=-1, keepdims=True)
        attn_norm = attn_res / np.maximum(row_sums, 1e-6)
        rollout = attn_norm @ rollout

    # CLS token attention to all patch tokens (skip CLS itself)
    patch_scores = rollout[0, 1:]
    grid_size = int(round(np.sqrt(patch_scores.shape[0])))
    if grid_size * grid_size != patch_scores.shape[0]:
        raise ValueError(
            f"Patch token count {patch_scores.shape[0]} is not a perfect square."
        )

    cam = patch_scores.reshape(grid_size, grid_size)
    return heatmap_array_to_data_url(cam, target_size=target_size, max_size=max_size)


def compute_vit_token_cam(
    patch_tokens: np.ndarray,
    target_size: tuple[int, int],
    max_size: int = 512,
) -> str:
    """Compute spatial activation map from final LayerNorm ViT patch tokens.

    Supports shape (1, N, D) or (N, D). Automatically drops [CLS] token when
    N - 1 is a perfect square.
    """
    arr = np.asarray(patch_tokens, dtype=np.float32)
    if arr.ndim == 3:
        arr = arr[0]  # (N, D)
    elif arr.ndim != 2:
        raise ValueError(f"Unsupported ViT token tensor shape: {arr.shape}")

    num_tokens = arr.shape[0]
    root_minus_1 = int(round(np.sqrt(max(0, num_tokens - 1))))
    root_exact = int(round(np.sqrt(num_tokens)))

    if root_minus_1 * root_minus_1 == num_tokens - 1 and num_tokens > 1:
        tokens = arr[1:]  # Drop [CLS]
        grid_size = root_minus_1
    elif root_exact * root_exact == num_tokens:
        tokens = arr
        grid_size = root_exact
    else:
        raise ValueError(
            f"Cannot reshape {num_tokens} ViT tokens into a square spatial grid."
        )

    energy = np.linalg.norm(tokens, axis=-1)  # (g*g,)
    cam = energy.reshape(grid_size, grid_size)
    return heatmap_array_to_data_url(cam, target_size=target_size, max_size=max_size)
