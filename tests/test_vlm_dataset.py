"""Unit and integration tests for Branch 2 VLM prompts and instruction-tuning datasets."""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from ai.classification.labeler import CANONICAL_LABELS
from ai.report_gen.prepare_vlm_dataset import (
    IUxRayVlmDataset,
    VlmInstructionRecord,
    balance_vlm_records,
    clean_iuxray_text,
    prepare_vlm_manifests,
)
from ai.report_gen.prompts import (
    build_user_prompt,
    format_hints_from_predictions,
    format_target_report,
    parse_report_sections,
)
from backend.core.schemas import DiseasePrediction

ROOT_DIR = Path(__file__).resolve().parents[1]
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
HAS_VLM_JSONL = all(
    (PROCESSED_DIR / f"vlm_{name}.jsonl").is_file() for name in ("train", "val", "test")
)


def test_prompts_and_section_parser() -> None:
    preds = [
        DiseasePrediction(label="Cardiomegaly", probability=0.84, threshold=0.56, positive=True),
        DiseasePrediction(
            label="Pleural Effusion", probability=0.79, threshold=0.76, positive=True
        ),
        DiseasePrediction(label="Fracture", probability=0.33, threshold=0.32, positive=True),
        DiseasePrediction(label="No Finding", probability=0.10, threshold=0.36, positive=False),
    ]
    hints = format_hints_from_predictions(preds)
    assert hints == ["Cardiomegaly (score 0.84)", "Pleural Effusion (score 0.79)"]
    assert (
        format_hints_from_predictions(
            [DiseasePrediction(label="Fracture", probability=0.45, threshold=0.32, positive=True)]
        )
        == []
    )

    guided = build_user_prompt(hints, guided=True)
    unguided = build_user_prompt(hints, guided=False)
    assert "Cardiomegaly" in guided
    assert "Cardiomegaly" not in unguided

    target = format_target_report("Heart is enlarged.", "Mild cardiomegaly.")
    findings, impression = parse_report_sections(target)
    assert findings == "Heart is enlarged."
    assert impression == "Mild cardiomegaly."

    bold_f, bold_i = parse_report_sections("**Findings:** Clear lungs.\n**Impression:** Normal.")
    assert bold_f == "Clear lungs."
    assert bold_i == "Normal."


def test_clean_iuxray_text_removes_xxxx_and_restores_xray() -> None:
    assert clean_iuxray_text("Normal chest x-XXXX.") == "Normal chest x-ray."
    cleaned = clean_iuxray_text(
        "XXXX basilar atelectasis. Results were discussed by Dr. XXXX at XXXX p.m."
    )
    assert "XXXX" not in cleaned
    assert cleaned == "Basilar atelectasis."
    assert clean_iuxray_text("Dr. XXXX <XXXX>") == ""


def test_synthetic_prepare_vlm_manifests_and_dataset(tmp_path: Path) -> None:
    img_dir = tmp_path / "images"
    img_dir.mkdir(parents=True)
    data_dir = tmp_path / "processed"
    data_dir.mkdir(parents=True)

    for split_idx, split_name in enumerate(("train", "val", "test")):
        rows = []
        for i in range(4):
            img_path = img_dir / f"{split_name}_{i}.png"
            arr = np.full((32, 32, 3), fill_value=(i * 40) % 255, dtype=np.uint8)
            Image.fromarray(arr, mode="RGB").save(img_path)

            row: dict[str, str | int] = {
                "uid": f"{split_idx}_{i}",
                "filename": img_path.name,
                "image_path": img_path.as_posix(),
                "projection": "Frontal",
                "findings": "" if i == 3 else f"Finding text {i}.",
                "impression": f"Impression text {i}.",
            }
            for lbl in CANONICAL_LABELS:
                row[lbl] = 1 if lbl == "No Finding" else 0
            rows.append(row)

        with (data_dir / f"{split_name}.csv").open("w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
            writer.writeheader()
            writer.writerows(rows)

    summary = prepare_vlm_manifests(data_dir=data_dir, require_both=True)
    assert summary["splits"]["train"]["kept_records"] == 3
    assert summary["splits"]["train"]["skipped_missing_section"] == 1

    ds = IUxRayVlmDataset(data_dir / "vlm_train.jsonl", guided_prob=0.5, seed=42)
    assert len(ds) == 3
    item = ds[0]
    assert isinstance(item["image"], Image.Image)
    assert item["image"].mode == "RGB"
    assert item["target_text"].startswith("Findings:\n")
    assert "\n\nImpression:\n" in item["target_text"]
    assert "prompt_guided" in item and "prompt_unguided" in item


def test_balance_vlm_records_caps_normal_ratio() -> None:
    def _rec(uid: str, labels: list[str]) -> VlmInstructionRecord:
        return VlmInstructionRecord(
            uid=uid,
            filename=f"{uid}.png",
            image_path=f"{uid}.png",
            positive_labels=labels,
            classifier_hints=labels,
            system_prompt="sys",
            prompt_unguided="u",
            prompt_guided="g",
            findings="f",
            impression="i",
            target_text="Findings:\nf\n\nImpression:\ni",
        )

    recs = [_rec(f"p{i}", ["Cardiomegaly"]) for i in range(10)] + [
        _rec(f"n{i}", ["No Finding"]) for i in range(20)
    ]
    balanced = balance_vlm_records(recs, max_normal_ratio=0.5, seed=42)
    patho_cnt = sum(1 for r in balanced if r.positive_labels != ["No Finding"])
    norm_cnt = sum(1 for r in balanced if r.positive_labels == ["No Finding"])
    assert patho_cnt == 10
    assert norm_cnt == 5


@pytest.mark.skipif(
    not HAS_VLM_JSONL,
    reason="VLM JSONL manifests not generated in this environment.",
)
def test_generated_vlm_jsonl_zero_leakage_and_format() -> None:
    split_uids: dict[str, set[str]] = {}
    for split_name in ("train", "val", "test"):
        jsonl_path = PROCESSED_DIR / f"vlm_{split_name}.jsonl"
        uids: set[str] = set()
        count = 0
        with jsonl_path.open("r", encoding="utf-8") as fh:
            for line in fh:
                rec = json.loads(line)
                count += 1
                uids.add(rec["uid"])
                assert rec["findings"]
                assert rec["impression"]
                assert not re.search(r"x{3,}", rec["target_text"], re.IGNORECASE)
                assert Path(rec["image_path"]).is_file()
                f_parsed, i_parsed = parse_report_sections(rec["target_text"])
                assert f_parsed == rec["findings"]
                assert i_parsed == rec["impression"]
        assert count > 0
        split_uids[split_name] = uids

    assert split_uids["train"].isdisjoint(split_uids["val"])
    assert split_uids["train"].isdisjoint(split_uids["test"])
    assert split_uids["val"].isdisjoint(split_uids["test"])
