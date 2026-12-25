from backend.core.schemas import DiseasePrediction, ReportContent
from backend.standards.icd10_mapper import Icd10Mapper
from backend.standards.vn_translator import translate_cxr_to_vietnamese

AI_DISCLAIMER_VI = "(Bản nháp gợi ý từ AI - cần bác sĩ CĐHA đọc và xác nhận)"
_BORDERLINE_DELTA = 0.05
_MODERATE_DELTA = 0.10


def _margin_tier(pred: DiseasePrediction) -> tuple[str, float]:
    """Classify confidence margin Δ = probability - threshold into clinical phrasing tiers."""
    delta = pred.probability - pred.threshold
    if delta < _BORDERLINE_DELTA:
        return "borderline", delta
    if delta < _MODERATE_DELTA:
        return "moderate", delta
    return "high", delta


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
        mo_ta = "\n".join(
            [
                f"Phim X-quang ngực {view_text}:",
                f"- {nf.finding_template_vi if nf else 'Hai trường phổi sáng đều.'}",
                AI_DISCLAIMER_VI,
            ]
        )
        ket_luan = (
            f"1. {nf.impression_template_vi if nf else 'Chưa phát hiện bất thường rõ rệt'} "
            f"({nf.icd10_code if nf else 'Z00.0'})."
        )
    else:
        nf_pred = next((p for p in predictions if p.label == "No Finding"), None)
        sorted_pos = sorted(positives, key=lambda p: p.probability, reverse=True)
        primary = [
            p
            for p in sorted_pos
            if p.probability >= 0.55 or (p.probability - p.threshold) >= _MODERATE_DELTA
        ]
        if not primary:
            primary = sorted_pos[:1]
        primary_labels = {p.label for p in primary}
        secondary = [p for p in sorted_pos if p.label not in primary_labels]

        # Keep conclusion concise (top 4 primary findings), preserving urgent pleural signs.
        conclusion_preds = primary[:4]
        for urgent_lbl in ("Pneumothorax", "Pleural Effusion"):
            urgent = next((p for p in primary if p.label == urgent_lbl), None)
            if urgent and urgent not in conclusion_preds:
                conclusion_preds = [*conclusion_preds[:3], urgent]

        finding_lines = [f"Phim X-quang ngực {view_text}:"]
        conclusion_items: list[str] = []

        for pred in primary:
            entry = mapper.lookup_label(pred.label)
            prob_pct = round(pred.probability * 100.0, 1)
            tier, delta = _margin_tier(pred)
            delta_pct = round(delta * 100.0, 1)
            delta_sign = "+" if delta_pct >= 0 else ""

            if entry:
                icd_suffix = f", ICD-10: {entry.icd10_code}" if entry.icd10_code else ""
                meta = f"[{entry.label_vi}: {prob_pct}%, Δ {delta_sign}{delta_pct}%{icd_suffix}]"
                if tier == "borderline":
                    finding_lines.append(
                        f"- Nghi ngờ mức độ nhẹ / sát ngưỡng {entry.label_vi.lower()}, "
                        f"cần đối chiếu thêm {meta}."
                    )
                elif tier == "moderate":
                    finding_lines.append(
                        f"- Gợi ý {entry.label_vi.lower()}: {entry.finding_template_vi} {meta}"
                    )
                else:
                    finding_lines.append(f"- {entry.finding_template_vi} {meta}")
            else:
                finding_lines.append(f"- Ghi nhận dấu hiệu gợi ý {pred.label} ({prob_pct}%).")

        for idx, pred in enumerate(conclusion_preds, start=1):
            entry = mapper.lookup_label(pred.label)
            tier, _ = _margin_tier(pred)
            if entry:
                icd_paren = f" ({entry.icd10_code})" if entry.icd10_code else ""
                if tier == "borderline":
                    conclusion_items.append(
                        f"{idx}. Nghi ngờ mức độ nhẹ / sát ngưỡng {entry.label_vi.lower()} "
                        f"(cần đối chiếu thêm){icd_paren}."
                    )
                else:
                    conclusion_items.append(
                        f"{idx}. {entry.impression_template_vi}{icd_paren}."
                    )
            else:
                conclusion_items.append(f"{idx}. Theo dõi {pred.label}.")

        if secondary:
            sec_labels: list[str] = []
            for pred in secondary:
                entry = mapper.lookup_label(pred.label)
                prob_pct = round(pred.probability * 100.0, 1)
                name = entry.label_vi if entry else pred.label
                sec_labels.append(f"{name} ({prob_pct}%)")
            finding_lines.append(
                "- Dấu hiệu xác suất thấp / cần loại trừ thêm: " + ", ".join(sec_labels) + "."
            )

        pos_map = {p.label: p for p in sorted_pos}
        if "Pleural Effusion" in pos_map and "Cardiomegaly" in pos_map:
            finding_lines.append(
                "- Lưu ý lâm sàng: Tràn dịch màng phổi có thể che lấp một phần bờ tim, "
                "cần đánh giá thận trọng chỉ số tim/ngực."
            )
        if (
            "Pleural Effusion" in pos_map
            and pos_map["Pleural Effusion"].probability >= 0.65
            and "Lung Opacity" in pos_map
        ):
            finding_lines.append(
                "- Lưu ý lâm sàng: Đám mờ nhu mô phổi đi kèm có thể do bóng dịch màng phổi "
                "hoặc xẹp phổi thụ động chồng lấp."
            )
        if nf_pred and nf_pred.positive and sorted_pos[0].probability < 0.62:
            finding_lines.append(
                "- Lưu ý: Dấu hiệu ở mức sát ngưỡng (kèm No Finding dương tính), "
                "cần bác sĩ đối chiếu trực tiếp trên phim."
            )

        finding_lines.append(AI_DISCLAIMER_VI)
        mo_ta = "\n".join(finding_lines)
        ket_luan = "\n".join(conclusion_items)

    raw_parts: list[str] = []
    if findings_en.strip():
        raw_parts.append(f"Findings: {findings_en.strip()}")
    if impression_en.strip():
        raw_parts.append(f"Impression: {impression_en.strip()}")

    return ReportContent(
        findings_en=findings_en.strip(),
        impression_en=impression_en.strip(),
        findings_vi=translate_cxr_to_vietnamese(findings_en),
        impression_vi=translate_cxr_to_vietnamese(impression_en),
        mo_ta_vi=mo_ta,
        ket_luan_vi=ket_luan,
        raw_text="\n".join(raw_parts),
        source=source,  # type: ignore[arg-type]
        ttft_ms=ttft_ms,
        latency_ms=latency_ms,
    )
