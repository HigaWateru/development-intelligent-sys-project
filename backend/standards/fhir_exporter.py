from datetime import UTC, datetime
from typing import Any

# Import FHIR R4B directly (supported across fhir.resources>=7.1, including v7.x and v8.x).
from fhir.resources.R4B.bundle import Bundle, BundleEntry
from fhir.resources.R4B.codeableconcept import CodeableConcept
from fhir.resources.R4B.coding import Coding
from fhir.resources.R4B.diagnosticreport import DiagnosticReport
from fhir.resources.R4B.identifier import Identifier
from fhir.resources.R4B.imagingstudy import ImagingStudy
from fhir.resources.R4B.observation import Observation
from fhir.resources.R4B.quantity import Quantity
from fhir.resources.R4B.reference import Reference

from backend.core.errors import AppError, ErrorCode
from backend.core.schemas import MohReportRecord
from backend.standards.icd10_mapper import Icd10Mapper


def _format_fhir_datetime(ngay_kq: str) -> str:
    try:
        dt = datetime.strptime(ngay_kq[:12], "%Y%m%d%H%M").replace(tzinfo=UTC)
        return dt.isoformat()
    except ValueError:
        return datetime.now(UTC).isoformat()


def _format_study_date(study_date: str | None) -> str | None:
    if not study_date or len(study_date) < 8:
        return None
    try:
        dt = datetime.strptime(study_date[:8], "%Y%m%d").replace(tzinfo=UTC)
        return dt.isoformat()
    except ValueError:
        return None


def export_fhir_r4_bundle(record: MohReportRecord, mapper: Icd10Mapper) -> dict[str, Any]:
    """Build and Pydantic-validate an HL7 FHIR R4 Bundle for a chest X-ray report.

    Contains:
      - `ImagingStudy`: DICOM UIDs, modality, started timestamp.
      - `Observation` (one per AI prediction): probability, threshold, ICD-10 CodeableConcept.
      - `DiagnosticReport`: LOINC 36643-5 + MOH service code, status, conclusion, ICD-10 codes.
    """
    try:
        service = mapper.resolve_service(record.ma_dich_vu)
        subject_ref = Reference(
            identifier=Identifier(
                system="urn:moh:vn:patient-id",
                value=record.dicom_metadata.patient_id or record.ma_lk,
            )
        )

        # FHIR R4 resource IDs only allow [A-Za-z0-9\-.] (no underscores).
        fhir_report_slug = record.report_id.replace("_", "-")

        # 1. ImagingStudy
        study_id = f"img-{fhir_report_slug}"
        study_uid = record.dicom_metadata.study_instance_uid or f"urn:uuid:{record.report_id}"
        study_started = _format_study_date(record.dicom_metadata.study_date)
        imaging_study = ImagingStudy(
            id=study_id,
            status="available",
            identifier=[
                Identifier(
                    system="urn:dicom:uid",
                    value=study_uid if study_uid.startswith("urn:") else f"urn:oid:{study_uid}",
                )
            ],
            subject=subject_ref,
            started=study_started,
            modality=[
                Coding(
                    system="http://dicom.nema.org/resources/ontology/DCM",
                    code=record.dicom_metadata.modality or "CR",
                )
            ],
            description=(
                f"{service.ten_chi_so}"
                + (
                    f" ({record.dicom_metadata.view_position})"
                    if record.dicom_metadata.view_position
                    else ""
                )
            ),
        )

        entries: list[BundleEntry] = [
            BundleEntry(fullUrl=f"urn:uuid:{study_id}", resource=imaging_study)
        ]

        # 2. Observation per pathology prediction
        obs_refs: list[Reference] = []
        for idx, pred in enumerate(record.predictions, start=1):
            obs_id = f"obs-{fhir_report_slug}-{idx}"
            codings: list[Coding] = [
                Coding(
                    system="urn:cxr-ai:chexpert",
                    code=pred.label,
                    display=pred.label_vi or pred.label,
                )
            ]
            if pred.icd10_code:
                codings.append(
                    Coding(
                        system="http://hl7.org/fhir/sid/icd-10",
                        code=pred.icd10_code,
                        display=pred.label_vi or pred.label,
                    )
                )

            interp_code = "POS" if pred.positive else "NEG"
            interp_display = "Positive" if pred.positive else "Negative"
            obs = Observation(
                id=obs_id,
                status=record.status,
                code=CodeableConcept(coding=codings, text=pred.label_vi or pred.label),
                subject=subject_ref,
                valueQuantity=Quantity(
                    value=round(pred.probability * 100.0, 2),
                    unit="%",
                    system="http://unitsofmeasure.org",
                    code="%",
                ),
                interpretation=[
                    CodeableConcept(
                        coding=[
                            Coding(
                                system="http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
                                code=interp_code,
                                display=interp_display,
                            )
                        ]
                    )
                ],
                note=[
                    {
                        "text": (
                            f"threshold={pred.threshold:.2f}; "
                            f"positive={str(pred.positive).lower()}"
                        )
                    }
                ],
            )
            entries.append(BundleEntry(fullUrl=f"urn:uuid:{obs_id}", resource=obs))
            obs_refs.append(Reference(reference=f"urn:uuid:{obs_id}"))

        # 3. DiagnosticReport
        conclusion_codes: list[CodeableConcept] = []
        for code in record.icd10_codes:
            entry = mapper.lookup_icd10(code)
            conclusion_codes.append(
                CodeableConcept(
                    coding=[
                        Coding(
                            system="http://hl7.org/fhir/sid/icd-10",
                            code=code,
                            display=entry.icd10_name_vi if entry else code,
                        )
                    ]
                )
            )

        report_id = f"dr-{fhir_report_slug}"
        report = DiagnosticReport(
            id=report_id,
            identifier=[
                Identifier(system="urn:moh:vn:ma-lk", value=record.ma_lk),
            ],
            status=record.status,
            category=[
                CodeableConcept(
                    coding=[
                        Coding(
                            system="http://terminology.hl7.org/CodeSystem/v2-0074",
                            code="RAD",
                            display="Radiology",
                        )
                    ]
                )
            ],
            code=CodeableConcept(
                coding=[
                    Coding(
                        system="http://loinc.org",
                        code=service.loinc_code,
                        display=service.loinc_display,
                    ),
                    Coding(
                        system="urn:moh:vn:dvkt",
                        code=service.ma_dich_vu,
                        display=service.ten_chi_so,
                    ),
                ],
                text=service.ten_chi_so,
            ),
            subject=subject_ref,
            issued=_format_fhir_datetime(record.ngay_kq),
            imagingStudy=[Reference(reference=f"urn:uuid:{study_id}")],
            result=obs_refs,
            conclusion=record.ket_luan_vi,
            conclusionCode=conclusion_codes,
        )
        entries.append(BundleEntry(fullUrl=f"urn:uuid:{report_id}", resource=report))

        bundle = Bundle(
            id=f"bundle-{fhir_report_slug}",
            type="collection",
            timestamp=_format_fhir_datetime(record.ngay_kq),
            entry=entries,
        )
        return bundle.model_dump(mode="json", exclude_none=True)
    except Exception as exc:
        raise AppError(
            ErrorCode.SCHEMA_VALIDATION_FAILED,
            f"HL7 FHIR R4 bundle generation/validation failed: {exc}",
            status_code=500,
        ) from exc
