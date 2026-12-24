import base64
import io
from dataclasses import dataclass
from typing import Any

import numpy as np
import pydicom
from PIL import Image, ImageOps
from pydicom.errors import InvalidDicomError
from pydicom.multival import MultiValue

from backend.core.errors import AppError, ErrorCode
from backend.core.schemas import DicomMetadata

# Standard image magic bytes for validation
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_JPEG_MAGIC = b"\xff\xd8\xff"
_DICM_OFFSET = 128
_DICM_MAGIC = b"DICM"

# PHI tags to strip before any logging or debug serialization (DICOM PS3.15 basic profile)
PHI_TAGS: tuple[str, ...] = (
    "PatientName",
    "PatientBirthDate",
    "PatientAddress",
    "PatientTelephoneNumbers",
    "OtherPatientIDs",
    "ReferringPhysicianName",
    "OperatorsName",
)


@dataclass
class ProcessedMedicalImage:
    normalized_png_bytes: bytes
    preview_image_base64: str
    dicom_metadata: DicomMetadata


def _first_float(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (MultiValue, list, tuple)):
        return float(value[0]) if len(value) > 0 else None
    return float(value)


def _is_dicom_payload(filename: str, data: bytes) -> bool:
    ext_is_dcm = filename.lower().endswith(".dcm")
    has_magic = (
        len(data) > _DICM_OFFSET + 4
        and data[_DICM_OFFSET : _DICM_OFFSET + 4] == _DICM_MAGIC
    )
    return ext_is_dcm or has_magic


def _to_preview_data_url(img_rgb: Image.Image, max_size: int = 512) -> str:
    w, h = img_rgb.size
    preview = img_rgb
    if max(w, h) > max_size:
        scale = max_size / float(max(w, h))
        preview = img_rgb.resize(
            (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
            Image.Resampling.BILINEAR,
        )
    buf = io.BytesIO()
    preview.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _encode_png(img_rgb: Image.Image) -> bytes:
    buf = io.BytesIO()
    img_rgb.save(buf, format="PNG")
    return buf.getvalue()


def _sanitize_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def process_dicom_bytes(
    data: bytes,
    max_dicom_bytes: int,
    preview_max_size: int = 512,
) -> ProcessedMedicalImage:
    """Parse DICOM bytes safely, apply windowing & MONOCHROME1 inversion, strip PHI."""
    if len(data) > max_dicom_bytes:
        raise AppError(
            ErrorCode.IMAGE_TOO_LARGE,
            f"DICOM file exceeds maximum allowed size ({max_dicom_bytes // (1024 * 1024)} MB).",
            status_code=413,
        )

    try:
        ds = pydicom.dcmread(io.BytesIO(data), force=False)
    except (InvalidDicomError, Exception) as exc:
        raise AppError(
            ErrorCode.INVALID_DICOM_FILE,
            f"Invalid or corrupted DICOM file: {exc}",
            status_code=400,
        ) from exc

    try:
        pixel_array = ds.pixel_array.astype(np.float32)
    except Exception as exc:
        raise AppError(
            ErrorCode.INVALID_DICOM_FILE,
            f"Unable to decode DICOM pixel data: {exc}",
            status_code=400,
        ) from exc

    # Handle multi-frame or RGB DICOM gracefully
    if pixel_array.ndim == 3 and pixel_array.shape[-1] in (3, 4):
        rgb = np.clip(pixel_array[..., :3], 0, 255).astype(np.uint8)
        img_rgb = Image.fromarray(rgb, mode="RGB")
        photometric = _sanitize_str(getattr(ds, "PhotometricInterpretation", "RGB"))
    else:
        if pixel_array.ndim > 2:
            pixel_array = pixel_array[0]

        slope = float(getattr(ds, "RescaleSlope", 1.0))
        intercept = float(getattr(ds, "RescaleIntercept", 0.0))
        pixel_array = pixel_array * slope + intercept

        wc = _first_float(getattr(ds, "WindowCenter", None))
        ww = _first_float(getattr(ds, "WindowWidth", None))
        if wc is not None and ww is not None and ww > 1e-6:
            low = wc - ww / 2.0
            high = wc + ww / 2.0
        else:
            low = float(np.percentile(pixel_array, 1.0))
            high = float(np.percentile(pixel_array, 99.0))
            if high - low < 1e-6:
                low = float(pixel_array.min())
                high = float(pixel_array.max())

        if high - low > 1e-6:
            norm = np.clip((pixel_array - low) / (high - low), 0.0, 1.0)
        else:
            norm = np.zeros_like(pixel_array, dtype=np.float32)

        photometric = _sanitize_str(getattr(ds, "PhotometricInterpretation", "MONOCHROME2"))
        # Invert MONOCHROME1 so air is dark and bones/cardiac silhouette are bright (MONOCHROME2).
        if photometric and photometric.upper() == "MONOCHROME1":
            norm = 1.0 - norm

        gray_u8 = (norm * 255.0).astype(np.uint8)
        img_rgb = Image.fromarray(gray_u8, mode="L").convert("RGB")

    # De-identify PHI fields in-memory (PS3.15 basic profile)
    for tag in PHI_TAGS:
        if hasattr(ds, tag):
            delattr(ds, tag)

    metadata = DicomMetadata(
        is_dicom=True,
        patient_id=_sanitize_str(getattr(ds, "PatientID", None)),
        study_instance_uid=_sanitize_str(getattr(ds, "StudyInstanceUID", None)),
        series_instance_uid=_sanitize_str(getattr(ds, "SeriesInstanceUID", None)),
        sop_instance_uid=_sanitize_str(getattr(ds, "SOPInstanceUID", None)),
        modality=_sanitize_str(getattr(ds, "Modality", "CR")),
        view_position=_sanitize_str(getattr(ds, "ViewPosition", None)),
        photometric_interpretation=photometric,
        study_date=_sanitize_str(getattr(ds, "StudyDate", None)),
        institution_name=_sanitize_str(getattr(ds, "InstitutionName", None)),
        original_width=img_rgb.size[0],
        original_height=img_rgb.size[1],
        preview_image_base64=_to_preview_data_url(img_rgb, max_size=preview_max_size),
    )

    return ProcessedMedicalImage(
        normalized_png_bytes=_encode_png(img_rgb),
        preview_image_base64=metadata.preview_image_base64 or "",
        dicom_metadata=metadata,
    )


def process_standard_image_bytes(
    data: bytes,
    max_image_bytes: int,
    preview_max_size: int = 512,
) -> ProcessedMedicalImage:
    """Validate and normalize PNG/JPEG bytes to 8-bit RGB."""
    if len(data) > max_image_bytes:
        raise AppError(
            ErrorCode.IMAGE_TOO_LARGE,
            f"Image file exceeds maximum allowed size ({max_image_bytes // (1024 * 1024)} MB).",
            status_code=413,
        )

    if not (data.startswith(_PNG_MAGIC) or data.startswith(_JPEG_MAGIC)):
        raise AppError(
            ErrorCode.INVALID_IMAGE_FORMAT,
            "Unsupported image format. Allowed formats: .dcm, .png, .jpg, .jpeg.",
            status_code=400,
        )

    try:
        with Image.open(io.BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img)
            img_rgb = img.convert("RGB")
    except Exception as exc:
        raise AppError(
            ErrorCode.INVALID_IMAGE_FORMAT,
            f"Failed to decode image file: {exc}",
            status_code=400,
        ) from exc

    preview_url = _to_preview_data_url(img_rgb, max_size=preview_max_size)
    metadata = DicomMetadata(
        is_dicom=False,
        original_width=img_rgb.size[0],
        original_height=img_rgb.size[1],
        preview_image_base64=preview_url,
    )
    return ProcessedMedicalImage(
        normalized_png_bytes=_encode_png(img_rgb),
        preview_image_base64=preview_url,
        dicom_metadata=metadata,
    )


def ingest_medical_image(
    filename: str,
    data: bytes,
    max_dicom_mb: int = 25,
    max_image_mb: int = 15,
    preview_max_size: int = 512,
) -> ProcessedMedicalImage:
    """Stage 0 ingestion entry point: validates and normalizes DICOM, PNG, or JPEG bytes."""
    if not data:
        raise AppError(
            ErrorCode.INVALID_IMAGE_FORMAT,
            "Uploaded file is empty.",
            status_code=400,
        )

    if _is_dicom_payload(filename, data):
        return process_dicom_bytes(
            data=data,
            max_dicom_bytes=max_dicom_mb * 1024 * 1024,
            preview_max_size=preview_max_size,
        )

    return process_standard_image_bytes(
        data=data,
        max_image_bytes=max_image_mb * 1024 * 1024,
        preview_max_size=preview_max_size,
    )
