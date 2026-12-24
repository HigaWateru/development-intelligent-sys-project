from backend.core.config import Settings
from backend.pipeline.bundle import load_model_bundle
from backend.pipeline.interface import BaseInferenceEngine, VlmRunnerProtocol
from backend.pipeline.mock_engine import MockInferenceEngine
from backend.pipeline.onnx_engine import RealInferenceEngine
from backend.pipeline.vlm_runner import OpenAICompatibleVlmRunner


def _build_vlm_runner(settings: Settings) -> VlmRunnerProtocol | None:
    if not settings.enable_vlm:
        return None

    if not settings.vlm_api_url:
        vlm_dir = settings.bundle_path / "vlm"
        if (vlm_dir / "model_4bit").exists():
            try:
                from ai.report_gen.runner import QwenVlmRunner
            except ModuleNotFoundError:
                return None
            return QwenVlmRunner(vlm_dir=vlm_dir)
        return None

    prompt_template: str | None = None
    model_name = settings.vlm_model_name or "InternVL2.5-1B-LoRA-4bit"
    max_new_tokens = 256
    temperature = 0.2

    try:
        bundle = load_model_bundle(settings.bundle_path)
        if bundle.vlm is not None:
            prompt_template = bundle.vlm.prompt_template
            model_name = settings.vlm_model_name or bundle.vlm.model_name
            max_new_tokens = int(bundle.vlm.generation_config.get("max_new_tokens", 256))
            temperature = float(bundle.vlm.generation_config.get("temperature", 0.2))
    except FileNotFoundError:
        pass

    runner = OpenAICompatibleVlmRunner(
        api_url=settings.vlm_api_url,
        model_name=model_name,
        api_key=settings.vlm_api_key,
        prompt_template=prompt_template,
        max_new_tokens=max_new_tokens,
        temperature=temperature,
        timeout_s=settings.inference_timeout_s,
    )
    runner.health_check()
    return runner


def create_inference_engine(settings: Settings) -> BaseInferenceEngine:
    """Instantiate the configured inference engine (`mock` or `real`)."""
    if settings.engine_mode == "real":
        return RealInferenceEngine(
            bundle_dir=settings.bundle_path,
            enable_vlm=settings.enable_vlm,
            heatmap_max_size=settings.heatmap_max_size,
            vlm_runner=_build_vlm_runner(settings),
            verify_checksums=settings.verify_bundle_checksums,
            warmup_on_startup=settings.warmup_on_startup,
        )
    return MockInferenceEngine(
        enable_vlm=settings.enable_vlm,
        heatmap_max_size=settings.heatmap_max_size,
    )
