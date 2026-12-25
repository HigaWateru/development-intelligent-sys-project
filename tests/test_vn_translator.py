from pathlib import Path

from backend.core.schemas import DiseasePrediction
from backend.standards.icd10_mapper import Icd10Mapper
from backend.standards.vn_report_template import build_vietnamese_template_report
from backend.standards.vn_translator import translate_cxr_to_vietnamese


def test_translate_cxr_normal_findings() -> None:
    findings = "The heart is normal in size. The mediastinum is unremarkable. The lungs are clear."
    impression = "No acute cardiopulmonary abnormality."

    vi_findings = translate_cxr_to_vietnamese(findings)
    vi_impression = translate_cxr_to_vietnamese(impression)

    assert vi_findings
    assert vi_impression
    assert "bình thường" in vi_findings.lower()
    assert "sáng" in vi_findings.lower() or "trong" in vi_findings.lower()
    assert "chưa phát hiện" in vi_impression.lower() or "không" in vi_impression.lower()


def test_translate_cxr_pathologies() -> None:
    text = (
        "There is cardiomegaly with mild pulmonary congestion. "
        "Small bilateral pleural effusions are present. "
        "Focal airspace disease in the right lower lobe suggests pneumonia."
    )
    translated = translate_cxr_to_vietnamese(text)
    lowered = translated.lower()

    assert "bóng tim to" in lowered or "tim to" in lowered
    assert "sung huyết phổi" in lowered
    assert "tràn dịch màng phổi" in lowered
    assert "viêm phổi" in lowered


def test_translate_cxr_costophrenic_blunting_and_atelectasis() -> None:
    findings = (
        "There is mild blunting of the right costophrenic which may represent "
        "pleural effusion or scarring. "
        "There is mild atelectasis in the right lung base."
    )
    impression = "Mild blunting of the right costophrenic without visible pneumothorax."

    vi_findings = translate_cxr_to_vietnamese(findings)
    vi_impression = translate_cxr_to_vietnamese(impression)

    assert "tù nhẹ góc sườn hoành phải" in vi_findings.lower()
    assert "tràn dịch màng phổi hoặc xơ sẹo" in vi_findings.lower()
    assert "xẹp phổi nhẹ ở vùng đáy phổi phải" in vi_findings.lower()
    assert "tù nhẹ góc sườn hoành phải" in vi_impression.lower()
    assert "không thấy tràn khí màng phổi" in vi_impression.lower()

    vi_alt = translate_cxr_to_vietnamese(
        "There is mild blunting of the right costophrenic which may represent "
        "atelectasis or pleural effusion. "
        "Mild blunting of the right costophrenic without definite pleural effusion."
    )
    assert "xẹp phổi hoặc tràn dịch màng phổi" in vi_alt.lower()
    assert "chưa thấy rõ tràn dịch màng phổi" in vi_alt.lower()
    assert "definite" not in vi_alt.lower()


def test_translate_cxr_empty_input() -> None:
    assert translate_cxr_to_vietnamese("") == ""
    assert translate_cxr_to_vietnamese("   \n  ") == ""


def test_build_vietnamese_template_report_populates_vi_fields() -> None:
    mapper = Icd10Mapper(Path("configs/moh_catalog.yaml"))
    preds = mapper.enrich_predictions(
        [
            DiseasePrediction(
                label="Cardiomegaly", probability=0.82, threshold=0.45, positive=True
            ),
        ]
    )
    findings_en = "Cardiomegaly is noted. There is no pleural effusion."
    impression_en = "Cardiomegaly without acute pulmonary edema."

    report = build_vietnamese_template_report(
        preds,
        mapper,
        view_position="PA",
        findings_en=findings_en,
        impression_en=impression_en,
    )

    assert report.findings_en == findings_en
    assert report.impression_en == impression_en
    assert report.findings_vi
    assert report.impression_vi
    assert "bóng tim to" in report.findings_vi.lower() or "tim to" in report.findings_vi.lower()
    assert "phù phổi" in report.impression_vi.lower()


def test_build_vietnamese_template_report_clinical_guards() -> None:
    mapper = Icd10Mapper(Path("configs/moh_catalog.yaml"))
    preds = mapper.enrich_predictions(
        [
            DiseasePrediction(
                label="Lung Opacity", probability=0.84, threshold=0.56, positive=True
            ),
            DiseasePrediction(
                label="Cardiomegaly", probability=0.82, threshold=0.56, positive=True
            ),
            DiseasePrediction(
                label="Pleural Effusion", probability=0.79, threshold=0.76, positive=True
            ),
            DiseasePrediction(
                label="Pneumonia", probability=0.42, threshold=0.40, positive=True
            ),
        ]
    )
    report = build_vietnamese_template_report(preds, mapper, view_position="PA")

    assert "J18.9" not in report.ket_luan_vi
    assert "J90" in report.ket_luan_vi
    assert "xác suất thấp" in report.mo_ta_vi.lower()
    assert "che lấp một phần bờ tim" in report.mo_ta_vi.lower()
    assert "bóng dịch màng phổi" in report.mo_ta_vi.lower()


def test_multiline_one_item_per_line() -> None:
    vi = translate_cxr_to_vietnamese(
        "1. Cardiomegaly is noted. 2. There is no pleural effusion."
    )
    vi_lines = vi.splitlines()
    assert len(vi_lines) == 2
    assert vi_lines[0].startswith("1. ")
    assert vi_lines[1].startswith("2. ")

    mapper = Icd10Mapper(Path("configs/moh_catalog.yaml"))
    preds = mapper.enrich_predictions(
        [
            DiseasePrediction(
                label="Cardiomegaly", probability=0.88, threshold=0.45, positive=True
            ),
            DiseasePrediction(
                label="Pleural Effusion", probability=0.73, threshold=0.50, positive=True
            ),
        ]
    )
    report = build_vietnamese_template_report(preds, mapper, view_position="PA")
    mo_ta_lines = report.mo_ta_vi.splitlines()
    ket_luan_lines = report.ket_luan_vi.splitlines()
    assert len(mo_ta_lines) >= 4
    assert mo_ta_lines[1].startswith("- ")
    assert mo_ta_lines[2].startswith("- ")
    assert len(ket_luan_lines) == 2
    assert ket_luan_lines[0].startswith("1. ")
    assert ket_luan_lines[1].startswith("2. ")


def test_margin_delta_adjusts_clinical_assertiveness() -> None:
    mapper = Icd10Mapper(Path("configs/moh_catalog.yaml"))
    preds = mapper.enrich_predictions(
        [
            DiseasePrediction(
                label="Cardiomegaly", probability=0.655, threshold=0.56, positive=True
            ),
            DiseasePrediction(
                label="Lung Lesion", probability=0.578, threshold=0.56, positive=True
            ),
            DiseasePrediction(
                label="Support Devices", probability=0.75, threshold=0.62, positive=True
            ),
        ]
    )
    report = build_vietnamese_template_report(preds, mapper, view_position="PA")
    mo_ta_lines = {line.lower(): line for line in report.mo_ta_vi.splitlines()}

    lesion_line = next(v for k, v in mo_ta_lines.items() if "nốt mờ phổi" in k)
    assert "nghi ngờ mức độ nhẹ / sát ngưỡng" in lesion_line.lower()
    assert "phát hiện nốt mờ" not in lesion_line.lower()
    assert "R91.1" in lesion_line

    support_line = next(v for k, v in mo_ta_lines.items() if "cản quang" in k)
    assert "ống nội khí quản" not in support_line.lower()
    assert "ICD-10:" not in support_line

    assert "nghi ngờ mức độ nhẹ / sát ngưỡng" in report.ket_luan_vi.lower()
    assert "Z96.8" not in report.ket_luan_vi

