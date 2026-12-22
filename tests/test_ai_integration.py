import hashlib
import io
import json
import threading
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from PIL import Image

from backend.core.schemas import DiseasePrediction
from backend.pipeline.bundle import (
    load_model_bundle,
    validate_bundle_against_catalog,
    verify_bundle_checksums,
)
from backend.pipeline.heatmap import compute_vit_attention_rollout, compute_vit_token_cam
from backend.pipeline.onnx_engine import RealInferenceEngine
from backend.pipeline.report_parser import (
    StreamingSectionTracker,
    build_vlm_prompt,
    parse_radiology_report,
)
from backend.pipeline.vlm_runner import OpenAICompatibleVlmRunner


def _make_png(width: int = 256, height: int = 256, value: int = 128) -> bytes:
    arr = np.full((height, width, 3), value, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return buf.getvalue()


class _FakeOnnxInput:
    def __init__(self, name: str = "input") -> None:
        self.name = name


class _FakeOnnxSession:
    def __init__(self, outputs: list[np.ndarray]) -> None:
        self._outputs = outputs
        self.last_feed: dict[str, np.ndarray] = {}

    def get_inputs(self) -> list[_FakeOnnxInput]:
        return [_FakeOnnxInput("images")]

    def get_outputs(self) -> list[object]:
        return [object() for _ in self._outputs]

    def run(self, _names: Any, feed: dict[str, np.ndarray]) -> list[np.ndarray]:
        self.last_feed = feed
        return self._outputs


def _write_fake_bundle(
    bundle_dir: Path,
    *,
    architecture: str = "densenet121",
    xai_method: str = "auto",
    preprocess: dict[str, Any] | None = None,
    labels: list[str] | None = None,
    include_cam_weights: bool = True,
) -> Path:
    clf_dir = bundle_dir / "classifier"
    clf_dir.mkdir(parents=True, exist_ok=True)
    onnx_file = clf_dir / "model.onnx"
    onnx_bytes = b"fake-onnx-model-bytes"
    onnx_file.write_bytes(onnx_bytes)

    lbls = labels or ["Cardiomegaly", "Pleural Effusion"]
    (clf_dir / "labels.json").write_text(json.dumps(lbls), encoding="utf-8")
    (clf_dir / "thresholds.json").write_text(
        json.dumps({"Cardiomegaly": 0.45, "Pleural Effusion": 0.50}),
        encoding="utf-8",
    )
    if preprocess is not None:
        (clf_dir / "preprocess.json").write_text(json.dumps(preprocess), encoding="utf-8")
    if include_cam_weights:
        np.save(clf_dir / "cam_weights.npy", np.ones((len(lbls), 4), dtype=np.float32))

    digest = hashlib.sha256(onnx_bytes).hexdigest()
    manifest = {
        "bundle_version": "v1.2.3-test",
        "classifier": {
            "architecture": architecture,
            "runtime": "onnxruntime",
            "xai_method": xai_method,
        },
        "checksums": {"classifier/model.onnx": f"sha256:{digest}"},
    }
    (bundle_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return bundle_dir


def test_real_engine_torchxrayvision_and_cnn_cam(tmp_path: Path) -> None:
    bundle_dir = _write_fake_bundle(
        tmp_path / "bundle_txrv",
        architecture="densenet121",
        xai_method="cam",
        preprocess={
            "input_size": [224, 224],
            "color_space": "L",
            "normalize_mode": "torchxrayvision",
        },
    )
    engine = RealInferenceEngine(bundle_dir=bundle_dir, heatmap_max_size=512)
    engine._bundle = load_model_bundle(bundle_dir)
    engine._cam_weights = np.load(bundle_dir / "classifier" / "cam_weights.npy")
    fake_sess = _FakeOnnxSession(
        [
            np.array([[1.8, -0.5]], dtype=np.float32),
            np.random.default_rng(0).uniform(0, 1, (1, 4, 7, 7)).astype(np.float32),
        ]
    )
    engine._session = fake_sess
    engine._input_name = "images"

    # Pixel value 255 must map to +1024.0 under TorchXRayVision normalization.
    res = engine.predict_classification(_make_png(640, 640, value=255), include_heatmap=True)
    tensor = fake_sess.last_feed["images"]
    assert tensor.shape == (1, 1, 224, 224)
    assert np.isclose(tensor.mean(), 1024.0, atol=1.0)
    assert res.predictions[0].label == "Cardiomegaly"
    assert res.predictions[0].positive is True
    assert res.heatmap_base64 is not None
    assert res.heatmap_base64.startswith("data:image/png;base64,")


def test_vit_attention_rollout_and_token_cam() -> None:
    # 1 + 14*14 = 197 tokens
    rng = np.random.default_rng(7)
    attn_5d = rng.uniform(0.01, 1.0, (1, 2, 4, 197, 197)).astype(np.float32)
    url_5d = compute_vit_attention_rollout(attn_5d, target_size=(640, 640), max_size=512)
    assert url_5d.startswith("data:image/png;base64,")

    attn_4d = rng.uniform(0.01, 1.0, (1, 4, 197, 197)).astype(np.float32)
    url_4d = compute_vit_attention_rollout(attn_4d, target_size=(224, 224), max_size=512)
    assert url_4d.startswith("data:image/png;base64,")

    tokens = rng.normal(0, 1, (1, 197, 384)).astype(np.float32)
    url_tok = compute_vit_token_cam(tokens, target_size=(800, 600), max_size=512)
    assert url_tok.startswith("data:image/png;base64,")


def test_bundle_checksum_and_catalog_validation(tmp_path: Path) -> None:
    bundle_dir = _write_fake_bundle(tmp_path / "bundle_ok")
    bundle = load_model_bundle(bundle_dir)
    assert verify_bundle_checksums(bundle) == []

    report = validate_bundle_against_catalog(
        bundle, {"Cardiomegaly", "Pleural Effusion", "No Finding"}
    )
    assert report["valid"] is True
    assert report["errors"] == []

    # Tamper with model.onnx -> checksum must fail
    (bundle_dir / "classifier" / "model.onnx").write_bytes(b"corrupted-bytes")
    assert len(verify_bundle_checksums(bundle)) == 1


def test_report_parser_and_streaming_tracker() -> None:
    f1, i1 = parse_radiology_report(
        "**Findings:** Enlarged cardiac silhouette. **Impression:** 1. Cardiomegaly."
    )
    assert f1 == "Enlarged cardiac silhouette."
    assert i1 == "1. Cardiomegaly."

    f2, i2 = parse_radiology_report("Clear lungs bilaterally without effusion.")
    assert f2 == "Clear lungs bilaterally without effusion."
    assert i2 == ""

    tracker = StreamingSectionTracker()
    chunks = []
    # Split headers right across token boundaries
    for tok in ["Find", "ings: ", "Clear lungs. ", "Impres", "sion: ", "1. Normal."]:
        chunks.extend(tracker.push(tok))
    chunks.extend(tracker.flush())

    findings = "".join(c.token for c in chunks if c.section == "findings").strip()
    impression = "".join(c.token for c in chunks if c.section == "impression").strip()
    assert findings == "Clear lungs."
    assert impression == "1. Normal."

    prompt = build_vlm_prompt(
        "Hints: {classifier_hints}",
        [DiseasePrediction(label="Cardiomegaly", probability=0.87, threshold=0.45, positive=True)],
    )
    assert "Cardiomegaly (87.0%)" in prompt


def test_openai_compatible_vlm_runner_streaming_and_cancel() -> None:
    sse_lines = [
        'data: {"choices":[{"delta":{"content":"Findings: Enlarged heart. "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Impression: 1. Cardiomegaly."}}]}\n\n',
        "data: [DONE]\n\n",
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": "test-vlm"}]})
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content="".join(sse_lines).encode("utf-8"),
        )

    runner = OpenAICompatibleVlmRunner(
        api_url="http://mock-vlm/v1",
        model_name="test-vlm",
        transport=httpx.MockTransport(handler),
    )
    assert runner.health_check() is True

    chunks = list(runner.stream_report(_make_png(64, 64)))
    findings = "".join(c.token for c in chunks if c.section == "findings").strip()
    impression = "".join(c.token for c in chunks if c.section == "impression").strip()
    assert "Enlarged heart." in findings
    assert "Cardiomegaly." in impression

    # Cancellation stops immediately before emitting chunks
    cancel = threading.Event()
    cancel.set()
    assert list(runner.stream_report(_make_png(64, 64), cancel_event=cancel)) == []
