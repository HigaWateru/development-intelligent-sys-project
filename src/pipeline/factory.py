from src.core.config import Settings
from src.pipeline.interface import BaseInferenceEngine
from src.pipeline.mock_engine import MockInferenceEngine
from src.pipeline.onnx_engine import RealInferenceEngine


def create_inference_engine(settings: Settings) -> BaseInferenceEngine:
    """Instantiate the configured inference engine (`mock` or `real`)."""
    if settings.engine_mode == "real":
        return RealInferenceEngine(
            bundle_dir=settings.bundle_path,
            enable_vlm=settings.enable_vlm,
            heatmap_max_size=settings.heatmap_max_size,
        )
    return MockInferenceEngine(
        enable_vlm=settings.enable_vlm,
        heatmap_max_size=settings.heatmap_max_size,
    )
