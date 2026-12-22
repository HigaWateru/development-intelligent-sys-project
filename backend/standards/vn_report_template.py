from backend.core.schemas import DiseasePrediction, ReportContent
from backend.standards.icd10_mapper import Icd10Mapper

AI_DISCLAIMER_VI = "(Bản nháp gợi ý từ AI - cần bác sĩ CĐHA đọc và xác nhận)"


def build_vietnamese_template_report(
    predictions: list[DiseasePrediction],
    mapper: Icd10Mapper,
    view_position: str | None = None,
    findings_en: str = "",
    impression_en: str = "",
    source: str = "template_fallback",
    ttft_ms: float | None = None,
    latency_ms: float = 0.0,
) -> ReportContent:
    """Build deterministic Vietnamese `MO_TA` and `KET_LUAN` from AI predictions + ICD-10.

    Used directly when `ENABLE_VLM=false`, on VLM timeout, and as localized clinical draft
    accompanying English VLM outputs.
    """
    positives = [p for p in predictions if p.positive and p.label != "No Finding"]
    view_text = f"tư thế {view_position}" if view_position else "thẳng"

    if not positives:
        nf = mapper.lookup_label("No Finding")
        mo_ta = (
            f"Phim X-quang ngực {view_text}. "
            f"{nf.finding_template_vi if nf else 'Hai trường phổi sáng đều.'} {AI_DISCLAIMER_VI}"
        )
        ket_luan = (
            f"{nf.impression_template_vi if nf else 'Chưa phát hiện bất thường rõ rệt'} "
            f"({nf.icd10_code if nf else 'Z00.0'})."
        )
    else:
        finding_lines = [f"Phim X-quang ngực {view_text}:"]
        conclusion_items: list[str] = []

        for idx, pred in enumerate(positives, start=1):
            entry = mapper.lookup_label(pred.label)
            prob_pct = round(pred.probability * 100.0, 1)
            if entry:
                finding_lines.append(
                    f"- {entry.finding_template_vi} "
                    f"[{entry.label_vi}: {prob_pct}%, ICD-10: {entry.icd10_code}]"
                )
                conclusion_items.append(
                    f"{idx}. {entry.impression_template_vi} ({entry.icd10_code})."
                )
            else:
                finding_lines.append(f"- Ghi nhận dấu hiệu gợi ý {pred.label} ({prob_pct}%).")
                conclusion_items.append(f"{idx}. Theo dõi {pred.label}.")

        finding_lines.append(AI_DISCLAIMER_VI)
        mo_ta = " ".join(finding_lines)
        ket_luan = " ".join(conclusion_items)

    raw_parts: list[str] = []
    if findings_en.strip():
        raw_parts.append(f"Findings: {findings_en.strip()}")
    if impression_en.strip():
        raw_parts.append(f"Impression: {impression_en.strip()}")

    return ReportContent(
        findings_en=findings_en.strip(),
        impression_en=impression_en.strip(),
        mo_ta_vi=mo_ta,
        ket_luan_vi=ket_luan,
        raw_text="\n".join(raw_parts),
        source=source,  # type: ignore[arg-type]
        ttft_ms=ttft_ms,
        latency_ms=latency_ms,
    )
