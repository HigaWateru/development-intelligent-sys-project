import re

from backend.core.schemas import DiseasePrediction, ReportSection, ReportStreamChunk

_IMPRESSION_HEADER_RE = re.compile(
    r"(?:^|\n|\s)(?:\*{0,2})\s*(?:impression|conclusion|summary)\s*(?:\*{0,2})\s*[:\-]\s*(?:\*{0,2})",
    re.IGNORECASE,
)
_FINDINGS_HEADER_RE = re.compile(
    r"^\s*(?:\*{0,2})\s*(?:findings|description)\s*(?:\*{0,2})\s*[:\-]\s*(?:\*{0,2})\s*",
    re.IGNORECASE,
)


def build_vlm_prompt(
    template: str,
    classification_hints: list[DiseasePrediction] | None = None,
) -> str:
    """Format the VLM prompt template with optional guided hints from Stage 1 classifier."""
    if not classification_hints:
        hint_text = "No classifier hints provided."
    else:
        positives = [
            p for p in classification_hints if p.positive and p.label != "No Finding"
        ]
        if positives:
            parts = [
                f"{p.label} ({p.probability * 100.0:.1f}%)" for p in positives[:5]
            ]
            hint_text = ", ".join(parts)
        else:
            hint_text = "No high-confidence abnormality detected."

    if "{classifier_hints}" in template:
        return template.format(classifier_hints=hint_text)
    return f"{template.strip()}\n\nClassifier hints: {hint_text}"


def parse_radiology_report(raw_text: str) -> tuple[str, str]:
    """Robustly split raw VLM output into `(findings, impression)`.

    Handles headings such as `Findings:`, `IMPRESSION:`, `**Findings:**`,
    `**Impression:**`, or missing headers gracefully.
    """
    cleaned = raw_text.strip()
    if not cleaned:
        return "", ""

    imp_match = _IMPRESSION_HEADER_RE.search(cleaned)
    if imp_match:
        findings_part = cleaned[: imp_match.start()].strip()
        impression_part = cleaned[imp_match.end() :].strip()
        findings_part = _FINDINGS_HEADER_RE.sub("", findings_part).strip()
        return findings_part, impression_part

    # No Impression header found -> strip optional Findings header and treat as findings.
    findings_only = _FINDINGS_HEADER_RE.sub("", cleaned).strip()
    return findings_only, ""


class StreamingSectionTracker:
    """Tracks `findings` vs `impression` section transitions across arbitrary token chunks."""

    _TAIL_LIMIT = 48

    def __init__(self) -> None:
        self._section: ReportSection = "findings"
        self._buffer = ""
        self._stripped_findings_header = False

    def push(self, token: str) -> list[ReportStreamChunk]:
        if not token:
            return []

        if self._section == "impression":
            return [ReportStreamChunk(token=token, section="impression", is_final=False)]

        self._buffer += token
        if not self._stripped_findings_header:
            stripped = _FINDINGS_HEADER_RE.sub("", self._buffer)
            if stripped != self._buffer:
                self._buffer = stripped
                self._stripped_findings_header = True
            elif len(self._buffer) < 16 and "\n" not in self._buffer and ":" not in self._buffer:
                # Hold briefly in case a `Findings:` header is split across early tokens.
                return []
            else:
                self._stripped_findings_header = True

        imp_match = _IMPRESSION_HEADER_RE.search(self._buffer)
        chunks: list[ReportStreamChunk] = []
        if imp_match:
            before = self._buffer[: imp_match.start()]
            after = self._buffer[imp_match.end() :]
            if before:
                chunks.append(
                    ReportStreamChunk(token=before, section="findings", is_final=False)
                )
            self._section = "impression"
            self._buffer = ""
            if after:
                chunks.append(
                    ReportStreamChunk(token=after, section="impression", is_final=False)
                )
            return chunks

        # Hold back a small tail so an `Impression:` header split across tokens is still caught.
        if len(self._buffer) > self._TAIL_LIMIT:
            emit_len = len(self._buffer) - self._TAIL_LIMIT
            emit_text = self._buffer[:emit_len]
            self._buffer = self._buffer[emit_len:]
            chunks.append(
                ReportStreamChunk(token=emit_text, section="findings", is_final=False)
            )
        return chunks

    def flush(self) -> list[ReportStreamChunk]:
        if not self._buffer:
            return []
        remaining = self._buffer
        self._buffer = ""
        if self._section == "findings":
            imp_match = _IMPRESSION_HEADER_RE.search(remaining)
            if imp_match:
                out: list[ReportStreamChunk] = []
                before = remaining[: imp_match.start()]
                after = remaining[imp_match.end() :]
                if before:
                    out.append(
                        ReportStreamChunk(token=before, section="findings", is_final=False)
                    )
                self._section = "impression"
                if after:
                    out.append(
                        ReportStreamChunk(token=after, section="impression", is_final=True)
                    )
                return out
        return [ReportStreamChunk(token=remaining, section=self._section, is_final=True)]
