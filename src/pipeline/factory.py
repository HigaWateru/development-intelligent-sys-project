from src.core.config import Settings
from src.pipeline.interface import BaseInferenceEngine, VlmRunnerProtocol
from src.pipeline.mock_engine import MockInferenceEngine
from src.pipeline.onnx_engine import RealInferenceEngine


def _build_vlm_runner(settings: Settings) -> VlmRunnerProtocol | None:
    if not settings.enable_vlm:
        return None
    vlm_dir = settings.bundle_path / "vlm"
    if not (vlm_dir / "model_4bit").exists():
        return None
    try:
        from src.report_gen.runner import QwenVlmRunner
    except ModuleNotFoundError:
        return None
    return QwenVlmRunner(vlm_dir=vlm_dir)


def create_inference_engine(settings: Settings) -> BaseInferenceEngine:
    """Instantiate the configured inference engine (`mock` or `real`)."""
    if settings.engine_mode == "real":
        return RealInferenceEngine(
            bundle_dir=settings.bundle_path,
            enable_vlm=settings.enable_vlm,
            heatmap_max_size=settings.heatmap_max_size,
            vlm_runner=_build_vlm_runner(settings),
        )
    return MockInferenceEngine(
        enable_vlm=settings.enable_vlm,
        heatmap_max_size=settings.heatmap_max_size,
    )
