import io
import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from src.backend.app import create_app
from src.core.config import Settings
from src.core.errors import AppError, ErrorCode
from tests.fixtures.dicom_factory import build_synthetic_dicom


def _make_png_bytes(width: int = 256, height: int = 256) -> bytes:
    arr = np.random.default_rng(42).integers(0, 255, (height, width, 3), dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return buf.getvalue()


def _parse_sse(raw: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw.split("\n\n"):
        block = block.strip()
        if not block:
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in block.split("\n"):
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


@pytest.fixture
def client(tmp_path: Path):
    settings = Settings(
        engine_mode="mock",
        enable_vlm=True,
        save_inference_artifacts=False,
        sqlite_db_path=str(tmp_path / "test_reports.db"),
        moh_catalog_path="configs/moh_catalog.yaml",
        xml4_xsd_path="configs/schemas/xml4_130_byt.xsd",
        max_queue_size=2,
    )
    app = create_app(settings=settings)
    with TestClient(app) as tc:
        yield tc


def test_health_ready_models_catalog(client: TestClient) -> None:
    r_health = client.get("/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "alive"

    r_ready = client.get("/ready")
    assert r_ready.status_code == 200
    body = r_ready.json()
    assert body["status"] == "ready"
    assert body["classifier_ready"] is True
    assert body["db_ready"] is True

    r_models = client.get("/api/v1/models")
    assert r_models.status_code == 200
    assert len(r_models.json()["classifier"]["labels"]) == 14

    r_catalog = client.get("/api/v1/catalog/icd10")
    assert r_catalog.status_code == 200
    assert r_catalog.json()["default_service"]["ma_dich_vu"] == "18.0012.0123"


def test_diagnose_dicom_review_and_export_flow(client: TestClient) -> None:
    dcm_bytes = build_synthetic_dicom(photometric_interpretation="MONOCHROME1", include_phi=True)
    res = client.post(
        "/api/v1/diagnose",
        files={"file": ("patient.dcm", dcm_bytes, "application/dicom")},
        data={"ma_lk": "LK20260001", "include_fhir": "true"},
    )
    assert res.status_code == 200
    data = res.json()
    report_id = data["report_id"]

    assert data["status"] == "preliminary"
    assert data["dicom_metadata"]["is_dicom"] is True
    assert data["classification"]["heatmap_base64"].startswith("data:image/png;base64,")
    assert data["fhir_bundle"]["resourceType"] == "Bundle"
    assert data["report"]["source"] == "vlm"
    assert len(data["icd10_codes"]) >= 1

    # Exporting XML4 before finalization must return 409 REPORT_NOT_FINALIZED
    r_block = client.get(f"/api/v1/reports/{report_id}/export?format=xml130")
    assert r_block.status_code == 409
    assert r_block.json()["error"]["code"] == ErrorCode.REPORT_NOT_FINALIZED.value

    # Preview export with allow_preliminary=true succeeds with warning header
    r_preview = client.get(
        f"/api/v1/reports/{report_id}/export?format=xml130&allow_preliminary=true"
    )
    assert r_preview.status_code == 200
    assert r_preview.headers["X-Report-Status"] == "preliminary"

    # Physician reviews and finalizes report
    r_review = client.patch(
        f"/api/v1/reports/{report_id}/review",
        json={
            "mo_ta_vi": "Bóng tim to. Chưa thấy tràn khí màng phổi.",
            "ket_luan_vi": "Tim to (I51.7).",
            "icd10_codes": ["I51.7"],
            "ma_bs_doc_kq": "012345/BYT-CCHN",
            "status": "final",
        },
    )
    assert r_review.status_code == 200
    assert r_review.json()["status"] == "final"

    # Exporting finalized XML4 succeeds
    r_xml = client.get(f"/api/v1/reports/{report_id}/export?format=xml130")
    assert r_xml.status_code == 200
    assert "application/xml" in r_xml.headers["content-type"]
    assert "<MA_LK>LK20260001</MA_LK>" in r_xml.text
    assert "<MA_BS_DOC_KQ>012345/BYT-CCHN</MA_BS_DOC_KQ>" in r_xml.text

    # Exporting FHIR R4 JSON succeeds
    r_fhir = client.get(f"/api/v1/reports/{report_id}/export?format=fhir_json")
    assert r_fhir.status_code == 200
    assert "application/fhir+json" in r_fhir.headers["content-type"]
    assert r_fhir.json()["resourceType"] == "Bundle"

    # List reports & fetch single report with audit trail
    r_list = client.get("/api/v1/reports?status=final")
    assert r_list.status_code == 200
    assert r_list.json()["total"] == 1

    r_get = client.get(f"/api/v1/reports/{report_id}")
    assert r_get.status_code == 200
    assert len(r_get.json()["audit_logs"]) == 2


def test_diagnose_stream_sse_sequence(client: TestClient) -> None:
    png_bytes = _make_png_bytes(320, 320)
    with client.stream(
        "POST",
        "/api/v1/diagnose/stream",
        files={"file": ("cxr.png", png_bytes, "image/png")},
        data={"ma_lk": "LK_STREAM_01"},
    ) as resp:
        assert resp.status_code == 200
        assert "text/event-stream" in resp.headers["content-type"]
        raw = "".join(resp.iter_text())

    events = _parse_sse(raw)
    names = [e[0] for e in events]
    assert names[0] == "metadata"
    assert names[1] == "classification"
    assert "report_token" in names
    assert names[-1] == "report_complete"


def test_report_not_found_and_queue_full() -> None:
    import asyncio

    from src.backend.concurrency import InferenceQueueGuard

    async def _exercise_queue() -> None:
        guard = InferenceQueueGuard(max_queue_size=1)
        async with guard.acquire():
            with pytest.raises(AppError) as exc:
                async with guard.acquire():
                    pass
            assert exc.value.code == ErrorCode.QUEUE_FULL
            assert exc.value.status_code == 429

    asyncio.run(_exercise_queue())


def test_report_not_found_returns_404(client: TestClient) -> None:
    res = client.get("/api/v1/reports/rpt_does_not_exist")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == ErrorCode.REPORT_NOT_FOUND.value
