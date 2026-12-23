"""Build leak-free VLM instruction-tuning JSONL manifests from ``data/processed/*.csv``."""

from __future__ import annotations

import argparse
import csv
import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from PIL import Image
from torch.utils.data import Dataset

from src.classification.labeler import CANONICAL_LABELS
from src.report_gen.prompts import (
    DEFAULT_SYSTEM_PROMPT,
    build_user_prompt,
    format_hints_from_label_row,
    format_target_report,
)


@dataclass(frozen=True)
class VlmInstructionRecord:
    uid: str
    filename: str
    image_path: str
    positive_labels: list[str]
    system_prompt: str
    prompt_unguided: str
    prompt_guided: str
    findings: str
    impression: str
    target_text: str


_XRAY_RE = re.compile(r"\bx-x{3,}\b", re.IGNORECASE)
_PHI_COMM_RE = re.compile(
    r"(?:these\s+findings\s+and\s+recommendations\s+were\s+discussed.*|"
    r"results\s+were\s+(?:communicated|discussed|faxed).*|"
    r"(?:\bby\s+)?dr\.\s*x{3,}(?:'s)?(?:\s*<x{3,}>)?.*|"
    r"(?:\bx{3,}'s|'s)?\s*was\s+notified\s+of\s+this\s+result.*)",
    re.IGNORECASE,
)
_TAG_XXXX_RE = re.compile(r"<\s*x{3,}\s*>", re.IGNORECASE)
_XXXX_RUN_RE = re.compile(r"x{3,}(?:[/\-,\s]+x{3,})*", re.IGNORECASE)
_STANDALONE_X_TOKEN_RE = re.compile(r"x{3,}", re.IGNORECASE)


def clean_iuxray_text(text: str) -> str:
    """Clean de-identification ``XXXX`` artifacts and PHI boilerplate from IU X-Ray text."""
    s = (text or "").strip()
    if not s:
        return ""
    s = _XRAY_RE.sub("x-ray", s)
    s = _PHI_COMM_RE.sub("", s)
    s = _TAG_XXXX_RE.sub(" ", s)
    s = _XXXX_RUN_RE.sub(" ", s)
    s = _STANDALONE_X_TOKEN_RE.sub(" ", s)
    s = re.sub(r"\s+([.,;:?!])", r"\1", s)
    s = re.sub(r"([.,;:?!])\s*[.,;:]+", r"\1", s)
    s = re.sub(r"(^|[.!?]\s+)[,;:\-]+\s*", r"\1", s)
    s = re.sub(r"\s{2,}", " ", s).strip(" ,;-")
    if re.fullmatch(r"[.\d\s,;:\-]+", s):
        return ""
    s = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), s)
    return s


def _clean_report_text(text: str) -> str:
    return clean_iuxray_text(text)


def build_vlm_records_from_csv(
    csv_path: Path,
    *,
    require_both: bool = True,
    root_dir: Path | None = None,
) -> tuple[list[VlmInstructionRecord], dict[str, int]]:
    """Convert a prepared classification split CSV into VLM instruction records."""
    records: list[VlmInstructionRecord] = []
    stats = {
        "total_rows": 0,
        "skipped_missing_section": 0,
        "skipped_missing_image": 0,
        "kept_records": 0,
    }
    base_dir = Path(root_dir) if root_dir is not None else Path(".")

    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            stats["total_rows"] += 1
            findings = _clean_report_text(row.get("findings", ""))
            impression = _clean_report_text(row.get("impression", ""))

            if require_both and (not findings or not impression):
                stats["skipped_missing_section"] += 1
                continue
            if not findings and not impression:
                stats["skipped_missing_section"] += 1
                continue

            img_path = Path(row["image_path"])
            resolved_img = (
                img_path if (img_path.is_absolute() or img_path.exists()) else base_dir / img_path
            )
            if not resolved_img.is_file():
                stats["skipped_missing_image"] += 1
                continue

            pos_labels = format_hints_from_label_row(row, labels=CANONICAL_LABELS)
            records.append(
                VlmInstructionRecord(
                    uid=str(row["uid"]).strip(),
                    filename=str(row["filename"]).strip(),
                    image_path=row["image_path"],
                    positive_labels=pos_labels,
                    system_prompt=DEFAULT_SYSTEM_PROMPT,
                    prompt_unguided=build_user_prompt(guided=False),
                    prompt_guided=build_user_prompt(pos_labels, guided=True),
                    findings=findings,
                    impression=impression,
                    target_text=format_target_report(findings, impression),
                )
            )
            stats["kept_records"] += 1

    return records, stats


def write_jsonl(records: list[VlmInstructionRecord], output_path: Path) -> None:
    """Write VLM instruction records as UTF-8 JSONL."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="\n") as fh:
        for rec in records:
            fh.write(json.dumps(asdict(rec), ensure_ascii=False) + "\n")


class IUxRayVlmDataset(Dataset[dict[str, Any]]):
    """PyTorch Dataset yielding ``(image, prompt, target_text)`` from ``vlm_*.jsonl``."""

    def __init__(
        self,
        jsonl_path: Path,
        *,
        guided_prob: float = 0.7,
        seed: int = 42,
        root_dir: Path | None = None,
    ) -> None:
        self.jsonl_path = Path(jsonl_path)
        self.guided_prob = float(guided_prob)
        self.seed = seed
        self.root_dir = Path(root_dir) if root_dir is not None else Path(".")
        self.records: list[dict[str, Any]] = []
        with self.jsonl_path.open("r", encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    self.records.append(json.loads(line))

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, index: int) -> dict[str, Any]:
        rec = self.records[index]
        img_path = Path(rec["image_path"])
        if not img_path.is_absolute() and not img_path.exists():
            img_path = self.root_dir / img_path
        with Image.open(img_path) as img:
            rgb = img.convert("RGB")

        # Deterministic per-index choice between guided and unguided prompt.
        use_guided = ((index * 2654435761 + self.seed) % 100) < int(round(self.guided_prob * 100))
        prompt = rec["prompt_guided"] if use_guided else rec["prompt_unguided"]
        return {
            "uid": rec["uid"],
            "filename": rec["filename"],
            "image": rgb,
            "system_prompt": rec["system_prompt"],
            "user_prompt": prompt,
            "target_text": rec["target_text"],
            "findings": rec["findings"],
            "impression": rec["impression"],
            "positive_labels": rec["positive_labels"],
        }


def prepare_vlm_manifests(
    *,
    data_dir: Path = Path("data/processed"),
    require_both: bool = True,
    root_dir: Path | None = None,
) -> dict[str, Any]:
    """Generate ``vlm_train.jsonl``, ``vlm_val.jsonl``, and ``vlm_test.jsonl``."""
    summary: dict[str, Any] = {
        "require_both": require_both,
        "splits": {},
    }
    for split_name in ("train", "val", "test"):
        csv_path = data_dir / f"{split_name}.csv"
        jsonl_path = data_dir / f"vlm_{split_name}.jsonl"
        records, stats = build_vlm_records_from_csv(
            csv_path,
            require_both=require_both,
            root_dir=root_dir,
        )
        write_jsonl(records, jsonl_path)
        unique_uids = len({r.uid for r in records})
        summary["splits"][split_name] = {
            **stats,
            "unique_uids": unique_uids,
            "output_path": jsonl_path.as_posix(),
        }

    summary_path = data_dir / "vlm_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare VLM instruction-tuning JSONL datasets.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/processed"))
    parser.add_argument(
        "--include-partial",
        action="store_true",
        help="Keep records that have only Findings or only Impression.",
    )
    args = parser.parse_args()

    summary = prepare_vlm_manifests(
        data_dir=args.data_dir,
        require_both=not args.include_partial,
    )
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
