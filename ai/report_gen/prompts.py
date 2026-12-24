"""Instruction prompts, guided hint formatting, and report section parser for Branch 2 VLM."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence

from ai.classification.labeler import CANONICAL_LABELS
from backend.core.schemas import DiseasePrediction

DEFAULT_SYSTEM_PROMPT = (
    "You are an expert thoracic radiologist. Analyze the chest X-ray image and write a "
    "concise, accurate radiology report containing exactly two sections: "
    "`Findings:` and `Impression:`. Ensure Findings and Impression are internally consistent "
    "with no self-contradictions. Only state observations supported by the image."
)

_FINDINGS_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:\*{1,2})?\s*findings\s*(?::\s*\*{1,2}|\*{1,2}\s*:|:)\s*",
    re.IGNORECASE,
)
_IMPRESSION_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:\*{1,2})?\s*impression\s*(?::\s*\*{1,2}|\*{1,2}\s*:|:)\s*",
    re.IGNORECASE,
)


def format_hints_from_predictions(
    predictions: Sequence[DiseasePrediction],
    *,
    max_hints: int = 3,
    min_confidence: float = 0.55,
) -> list[str]:
    """Convert Branch 1 predictions into concise, high-confidence hints (or empty if unsure)."""
    positives = [
        p
        for p in predictions
        if p.positive and p.label != "No Finding" and p.probability >= min_confidence
    ]
    positives.sort(key=lambda p: p.probability, reverse=True)
    return [f"{p.label} (score {p.probability:.2f})" for p in positives[:max_hints]]


def format_hints_from_label_row(
    row: Mapping[str, str | int],
    *,
    labels: Sequence[str] = CANONICAL_LABELS,
) -> list[str]:
    """Extract positive pathology names from a processed CSV row for instruction tuning."""
    positives = [lbl for lbl in labels if lbl != "No Finding" and int(row.get(lbl, 0)) == 1]
    if not positives:
        return ["No Finding"]
    return positives


def build_user_prompt(
    classifier_hints: Sequence[str] | None = None,
    *,
    guided: bool = True,
) -> str:
    """Build the VLM user instruction prompt with optional Branch 1 classifier hints."""
    if guided and classifier_hints:
        hints_str = ", ".join(classifier_hints)
        return (
            f"Preliminary classifier hints: {hints_str}.\n"
            "Using the chest X-ray image as primary evidence and these hints as reference, "
            "write the `Findings:` and `Impression:` sections."
        )
    return (
        "Examine this frontal chest X-ray image and write the `Findings:` and `Impression:` "
        "sections."
    )


def format_target_report(findings: str, impression: str) -> str:
    """Format ground-truth Findings and Impression into canonical two-section output."""
    f_clean = re.sub(r"\s+", " ", findings or "").strip()
    i_clean = re.sub(r"\s+", " ", impression or "").strip()
    if f_clean and i_clean:
        return f"Findings:\n{f_clean}\n\nImpression:\n{i_clean}"
    if i_clean:
        return f"Impression:\n{i_clean}"
    return f"Findings:\n{f_clean}"


def parse_report_sections(text: str) -> tuple[str, str]:
    """Parse raw VLM output into ``(findings_en, impression_en)`` cleanly."""
    cleaned = (text or "").strip()
    if not cleaned:
        return "", ""

    f_match = _FINDINGS_HEADER_RE.search(cleaned)
    i_match = _IMPRESSION_HEADER_RE.search(cleaned)

    if f_match and i_match:
        if f_match.start() < i_match.start():
            findings = cleaned[f_match.end() : i_match.start()].strip()
            impression = cleaned[i_match.end() :].strip()
        else:
            impression = cleaned[i_match.end() : f_match.start()].strip()
            findings = cleaned[f_match.end() :].strip()
        return findings, impression

    if i_match:
        before = cleaned[: i_match.start()].strip()
        impression = cleaned[i_match.end() :].strip()
        return before, impression

    if f_match:
        return cleaned[f_match.end() :].strip(), ""

    return cleaned, ""
