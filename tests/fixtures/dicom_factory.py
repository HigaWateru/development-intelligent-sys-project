"""Synthetic DICOM fixtures (MONOCHROME1 & MONOCHROME2) for CI without patient data."""

import io

import numpy as np
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid


def build_synthetic_dicom(
    photometric_interpretation: str = "MONOCHROME2",
    rows: int = 128,
    cols: int = 128,
    include_phi: bool = False,
    gradient: bool = True,
) -> bytes:
    """Create a valid in-memory 16-bit grayscale DICOM file."""
    file_meta = FileMetaDataset()
    file_meta.MediaStorageSOPClassUID = "1.2.840.10008.5.1.4.1.1.1.1"  # Digital X-Ray Image
    file_meta.MediaStorageSOPInstanceUID = generate_uid()
    file_meta.TransferSyntaxUID = ExplicitVRLittleEndian

    ds = FileDataset("synthetic.dcm", {}, file_meta=file_meta, preamble=b"\0" * 128)

    ds.PatientID = "ANON_PT_001"
    if include_phi:
        ds.PatientName = "NGUYEN^VAN^A"
        ds.PatientBirthDate = "19850101"
        ds.PatientAddress = "Ha Noi, Vietnam"

    ds.StudyInstanceUID = generate_uid()
    ds.SeriesInstanceUID = generate_uid()
    ds.SOPInstanceUID = file_meta.MediaStorageSOPInstanceUID
    ds.Modality = "CR"
    ds.ViewPosition = "PA"
    ds.StudyDate = "20261222"
    ds.InstitutionName = "PTIT Demo Hospital"

    ds.Rows = rows
    ds.Columns = cols
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = photometric_interpretation
    ds.BitsAllocated = 16
    ds.BitsStored = 12
    ds.HighBit = 11
    ds.PixelRepresentation = 0
    ds.RescaleSlope = 1.0
    ds.RescaleIntercept = 0.0
    ds.WindowCenter = 2048.0
    ds.WindowWidth = 4096.0

    if gradient:
        arr = np.tile(np.linspace(0, 4095, cols, dtype=np.uint16), (rows, 1))
    else:
        arr = np.full((rows, cols), 1024, dtype=np.uint16)
    ds.PixelData = arr.tobytes()

    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    return buf.getvalue()
