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
