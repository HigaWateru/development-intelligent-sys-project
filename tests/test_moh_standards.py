from pathlib import Path

from lxml import etree

from backend.core.schemas import DicomMetadata, DiseasePrediction, MohReportRecord
from backend.standards.fhir_exporter import export_fhir_r4_bundle
from backend.standards.icd10_mapper import Icd10Mapper
from backend.standards.vn_report_template import build_vietnamese_template_report
from backend.standards.xml130_exporter import Xml130Exporter

CATALOG_PATH = Path("configs/moh_catalog.yaml")
XSD_PATH = Path("configs/schemas/xml4_130_byt.xsd")


def _sample_record(mapper: Icd10Mapper) -> MohReportRecord:
    preds = mapper.enrich_predictions(
        [
            DiseasePrediction(
                label="Cardiomegaly", probability=0.88, threshold=0.45, positive=True
            ),
            DiseasePrediction(
                label="Pleural Effusion", probability=0.73, threshold=0.50, positive=True
            ),
            DiseasePrediction(
                label="Pneumothorax", probability=0.08, threshold=0.40, positive=False
            ),
        ]
    )
    report = build_vietnamese_template_report(preds, mapper, view_position="PA")
    codes = mapper.extract_positive_icd10_codes(preds)

    return MohReportRecord(
        report_id="rpt_test_001",
        request_id="req_test_001",
        ma_lk="2612220001",
        ma_dich_vu="18.0012.0123",
        ma_chi_so="XQ_NGUC_THANG",
        ten_chi_so="Chụp X-quang ngực thẳng",
        status="final",
        dicom_metadata=DicomMetadata(
            is_dicom=True,
            patient_id="PT_001",
            study_instance_uid="1.2.840.113619.2.55.3.1234",
            modality="CR",
            view_position="PA",
            photometric_interpretation="MONOCHROME2",
            study_date="20261222",
        ),
        predictions=preds,
        findings_en="",
        impression_en="",
        mo_ta_vi=report.mo_ta_vi,
        ket_luan_vi=report.ket_luan_vi,
        report_source="template_fallback",
        icd10_codes=codes,
        ma_bs_doc_kq="012345/BYT-CCHN",
        ngay_kq="202612221430",
        model_bundle_version="v0.1.0-mock",
        created_at="2026-12-22T07:30:00+00:00",
        updated_at="2026-12-22T07:35:00+00:00",
    )


def test_icd10_mapper_loads_full_catalog() -> None:
    mapper = Icd10Mapper(CATALOG_PATH)
    catalog = mapper.get_catalog_response()
    assert len(catalog.pathologies) == 14
    assert mapper.lookup_label("Cardiomegaly").icd10_code == "I51.7"
    assert mapper.lookup_label("Atelectasis").icd10_code == "J98.1"
    assert mapper.lookup_label("Pleural Effusion").icd10_code == "J90"
    assert mapper.lookup_label("Pneumonia").icd10_code == "J18.9"
    assert mapper.lookup_label("Lung Lesion").icd10_code == "R91.1"
    assert mapper.lookup_label("Lung Opacity").icd10_code == "R91.8"

    support = mapper.lookup_label("Support Devices")
    assert support is not None
    assert support.icd10_code == ""
    assert "ống nội khí quản" not in support.finding_template_vi.lower()
    assert mapper.lookup_icd10("") is None

    # Support Devices alone with No Finding positive should not inject Z96.8
    preds = mapper.enrich_predictions(
        [
            DiseasePrediction(
                label="Support Devices", probability=0.72, threshold=0.62, positive=True
            ),
            DiseasePrediction(
                label="No Finding", probability=0.60, threshold=0.36, positive=True
            ),
        ]
    )
    assert mapper.extract_positive_icd10_codes(preds) == ["Z00.0"]


def test_xml130_exporter_passes_xsd_validation() -> None:
    mapper = Icd10Mapper(CATALOG_PATH)
    exporter = Xml130Exporter(XSD_PATH)
    record = _sample_record(mapper)

    xml_bytes = exporter.export_xml4(record)
    root = etree.fromstring(xml_bytes)

    assert root.tag == "DS_CHI_TIET_CLS"
    item = root.find("CHI_TIET_CLS")
    assert item is not None
    assert item.findtext("MA_LK") == "2612220001"
    assert item.findtext("MA_DICH_VU") == "18.0012.0123"
    assert item.findtext("MA_BS_DOC_KQ") == "012345/BYT-CCHN"
    assert "I51.7" in (item.findtext("KET_LUAN") or "")
    assert "J90" in (item.findtext("KET_LUAN") or "")


def test_fhir_exporter_creates_valid_r4_bundle() -> None:
    mapper = Icd10Mapper(CATALOG_PATH)
    record = _sample_record(mapper)

    bundle = export_fhir_r4_bundle(record, mapper)
    assert bundle["resourceType"] == "Bundle"
    assert bundle["type"] == "collection"

    resource_types = [entry["resource"]["resourceType"] for entry in bundle["entry"]]
    assert "ImagingStudy" in resource_types
    assert resource_types.count("Observation") == len(record.predictions)
    assert "DiagnosticReport" in resource_types

    dr = next(
        e["resource"]
        for e in bundle["entry"]
        if e["resource"]["resourceType"] == "DiagnosticReport"
    )
    assert dr["status"] == "final"
    codings = dr["code"]["coding"]
    assert any(c["system"] == "http://loinc.org" and c["code"] == "36643-5" for c in codings)
    conclusion_codes = [c["coding"][0]["code"] for c in dr["conclusionCode"]]
    assert "I51.7" in conclusion_codes
    assert "J90" in conclusion_codes
