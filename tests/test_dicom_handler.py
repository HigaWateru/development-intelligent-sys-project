import io

import numpy as np
import pytest
from PIL import Image

from backend.core.errors import AppError, ErrorCode
from backend.standards.dicom_handler import ingest_medical_image
from tests.fixtures.dicom_factory import build_synthetic_dicom


def _make_png(width: int = 128, height: int = 128) -> bytes:
    arr = np.zeros((height, width, 3), dtype=np.uint8)
    arr[:, :, 0] = np.linspace(0, 255, width, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return buf.getvalue()


def test_ingest_png_image() -> None:
    png_bytes = _make_png(640, 480)
    processed = ingest_medical_image("chest.png", png_bytes, preview_max_size=512)

    assert processed.dicom_metadata.is_dicom is False
    assert processed.dicom_metadata.original_width == 640
    assert processed.dicom_metadata.original_height == 480
    assert processed.preview_image_base64.startswith("data:image/png;base64,")

    with Image.open(io.BytesIO(processed.normalized_png_bytes)) as img:
        assert img.mode == "RGB"
        assert img.size == (640, 480)


def test_ingest_dicom_monochrome2_and_phi_deid() -> None:
    dcm_bytes = build_synthetic_dicom(
        photometric_interpretation="MONOCHROME2",
        include_phi=True,
    )
    processed = ingest_medical_image("xray.dcm", dcm_bytes)
    meta = processed.dicom_metadata

    assert meta.is_dicom is True
    assert meta.modality == "CR"
    assert meta.view_position == "PA"
    assert meta.photometric_interpretation == "MONOCHROME2"
    assert meta.patient_id == "ANON_PT_001"
    # Ensure PHI tags are never exposed in serialized metadata
    dumped = meta.model_dump_json()
    assert "NGUYEN^VAN^A" not in dumped
    assert "19850101" not in dumped


def test_ingest_dicom_monochrome1_is_inverted() -> None:
    m1_bytes = build_synthetic_dicom(photometric_interpretation="MONOCHROME1", gradient=True)
    m2_bytes = build_synthetic_dicom(photometric_interpretation="MONOCHROME2", gradient=True)

    p1 = ingest_medical_image("m1.dcm", m1_bytes)
    p2 = ingest_medical_image("m2.dcm", m2_bytes)

    with Image.open(io.BytesIO(p1.normalized_png_bytes)) as im1:
        a1 = np.asarray(im1.convert("L"), dtype=np.float32)
    with Image.open(io.BytesIO(p2.normalized_png_bytes)) as im2:
        a2 = np.asarray(im2.convert("L"), dtype=np.float32)

    # Left side of MONOCHROME1 gradient (pixel=0) must be bright after inversion; opposite of M2.
    assert a1[0, 0] > a1[0, -1]
    assert a2[0, 0] < a2[0, -1]


def test_reject_invalid_dicom_and_format() -> None:
    with pytest.raises(AppError) as exc_dcm:
        ingest_medical_image("corrupt.dcm", b"not-a-valid-dicom-file")
    assert exc_dcm.value.code == ErrorCode.INVALID_DICOM_FILE

    with pytest.raises(AppError) as exc_img:
        ingest_medical_image("fake.png", b"plain text pretending to be png")
    assert exc_img.value.code == ErrorCode.INVALID_IMAGE_FORMAT


def test_reject_oversized_file() -> None:
    png_bytes = _make_png(64, 64)
    with pytest.raises(AppError) as exc:
        ingest_medical_image("huge.png", png_bytes, max_image_mb=0)
    assert exc.value.code == ErrorCode.IMAGE_TOO_LARGE
    assert exc.value.status_code == 413
