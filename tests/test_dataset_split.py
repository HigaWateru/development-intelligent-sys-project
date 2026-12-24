"""Tests for IU X-Ray 14-label mapping, Frontal filtering, and leak-free UID splitting."""

from __future__ import annotations

import csv
from pathlib import Path

import pytest

from ai.classification.labeler import (
    CANONICAL_LABELS,
    PATHOLOGY_LABELS,
    extract_14_labels,
    load_catalog_labels,
)
from ai.classification.prepare_dataset import (
    load_and_merge_iuxray,
    run_pipeline,
    split_records_by_uid,
)

ROOT_DIR = Path(__file__).resolve().parents[1]
CATALOG_PATH = ROOT_DIR / "configs" / "moh_catalog.yaml"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
HAS_PROCESSED_SPLITS = all(
    (PROCESSED_DIR / f"{name}.csv").is_file() for name in ("train", "val", "test")
)


def test_canonical_labels_match_moh_catalog() -> None:
    catalog_labels = load_catalog_labels(CATALOG_PATH)
    assert len(catalog_labels) == 14
    assert tuple(catalog_labels) == CANONICAL_LABELS


def test_labeler_handles_positives_and_negations() -> None:
    negated = extract_14_labels(
        mesh="normal",
        problems="normal",
        findings=(
            "Lungs are clear of focal airspace disease, pneumothorax, or pleural effusion. "
            "No cardiomegaly or pulmonary edema."
        ),
        impression="No acute cardiopulmonary abnormality.",
    )
    assert negated["No Finding"] == 1
    assert all(negated[lbl] == 0 for lbl in PATHOLOGY_LABELS)

    positive = extract_14_labels(
        mesh="Cardiomegaly/mild;Pneumothorax/apex/right",
        problems="Cardiomegaly;Pneumothorax",
        findings="Small right apical pneumothorax. Left pacemaker in place.",
        impression="Cardiomegaly and small pneumothorax.",
    )
    assert positive["Cardiomegaly"] == 1
    assert positive["Pneumothorax"] == 1
    assert positive["Support Devices"] == 1
    assert positive["No Finding"] == 0
    assert positive["Pleural Effusion"] == 0

    phrase_match = extract_14_labels(
        findings="The heart is enlarged. Small amount of left pleural fluid.",
        impression="Cardiomegaly.",
    )
    assert phrase_match["Cardiomegaly"] == 1
    assert phrase_match["Pleural Effusion"] == 1


def test_synthetic_merge_filter_and_zero_leakage_split(tmp_path: Path) -> None:
    images_dir = tmp_path / "images" / "images_normalized"
    images_dir.mkdir(parents=True)

    reports_csv = tmp_path / "indiana_reports.csv"
    projections_csv = tmp_path / "indiana_projections.csv"

    report_rows = []
    projection_rows = []
    for idx in range(1, 41):
        uid = str(idx)
        mesh = "normal"
        problems = "normal"
        findings = "Clear lungs."
        if idx % 5 == 0:
            mesh = "Cardiomegaly/mild"
            problems = "Cardiomegaly"
            findings = "Mild cardiomegaly."
        elif idx % 7 == 0:
            mesh = "Pleural Effusion/right"
            problems = "Pleural Effusion"
            findings = "Small right pleural effusion."

        report_rows.append(
            {
                "uid": uid,
                "MeSH": mesh,
                "Problems": problems,
                "image": "Chest PA and Lateral",
                "indication": "Routine",
                "comparison": "None",
                "findings": findings,
                "impression": findings,
            }
        )

        # Two Frontal images for even UIDs + one Lateral image that must be filtered out.
        f1 = f"{uid}_IM-0001-1001.dcm.png"
        (images_dir / f1).write_bytes(b"png")
        projection_rows.append({"uid": uid, "filename": f1, "projection": "Frontal"})

        if idx % 2 == 0:
            f2 = f"{uid}_IM-0001-1002.dcm.png"
            (images_dir / f2).write_bytes(b"png")
            projection_rows.append({"uid": uid, "filename": f2, "projection": "Frontal"})

        lat = f"{uid}_IM-0001-2001.dcm.png"
        (images_dir / lat).write_bytes(b"png")
        projection_rows.append({"uid": uid, "filename": lat, "projection": "Lateral"})

    # Add one Frontal row whose PNG file is missing on disk (must be skipped).
    projection_rows.append(
        {"uid": "1", "filename": "1_missing.dcm.png", "projection": "Frontal"}
    )

    with reports_csv.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(report_rows[0].keys()))
        writer.writeheader()
        writer.writerows(report_rows)

    with projections_csv.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=["uid", "filename", "projection"])
        writer.writeheader()
        writer.writerows(projection_rows)

    records, stats = load_and_merge_iuxray(
        reports_csv=reports_csv,
        projections_csv=projections_csv,
        images_dir=images_dir,
        catalog_path=CATALOG_PATH,
    )
    assert stats["non_matching_projection"] == 40
    assert stats["missing_image_file"] == 1
    assert len(records) == 60
    assert all(r.projection == "Frontal" for r in records)

    splits_a = split_records_by_uid(records, ratios=(0.70, 0.15, 0.15), seed=42)
    splits_b = split_records_by_uid(records, ratios=(0.70, 0.15, 0.15), seed=42)

    # Deterministic splits
    assert [r.filename for r in splits_a["train"]] == [r.filename for r in splits_b["train"]]
    assert [r.filename for r in splits_a["val"]] == [r.filename for r in splits_b["val"]]
    assert [r.filename for r in splits_a["test"]] == [r.filename for r in splits_b["test"]]

    train_uids = {r.uid for r in splits_a["train"]}
    val_uids = {r.uid for r in splits_a["val"]}
    test_uids = {r.uid for r in splits_a["test"]}

    # 0% UID leakage across all pairs
    assert train_uids.isdisjoint(val_uids)
    assert train_uids.isdisjoint(test_uids)
    assert val_uids.isdisjoint(test_uids)
    assert len(train_uids) + len(val_uids) + len(test_uids) == 40

    # Verify UID ratio is ~70/15/15 across 40 UIDs
    assert 26 <= len(train_uids) <= 30
    assert 4 <= len(val_uids) <= 8
    assert 4 <= len(test_uids) <= 8

    # Verify run_pipeline writes expected CSVs
    out_dir = tmp_path / "processed"
    run_pipeline(
        dataset_dir=tmp_path,
        output_dir=out_dir,
        catalog_path=CATALOG_PATH,
        seed=42,
    )
    for split_name in ("train", "val", "test"):
        assert (out_dir / f"{split_name}.csv").is_file()
    assert (out_dir / "split_summary.json").is_file()


@pytest.mark.skipif(
    not HAS_PROCESSED_SPLITS,
    reason="Processed IU X-Ray CSV splits not generated in this environment.",
)
def test_generated_iuxray_splits_have_zero_leakage_and_valid_schema() -> None:
    catalog_labels = load_catalog_labels(CATALOG_PATH)
    split_uids: dict[str, set[str]] = {}
    split_files: dict[str, set[str]] = {}
    class_counts_by_split: dict[str, dict[str, int]] = {}

    for split_name in ("train", "val", "test"):
        csv_path = PROCESSED_DIR / f"{split_name}.csv"
        with csv_path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            assert reader.fieldnames is not None
            for lbl in catalog_labels:
                assert lbl in reader.fieldnames

            uids: set[str] = set()
            files: set[str] = set()
            pos_counts = {lbl: 0 for lbl in catalog_labels}

            for row in reader:
                assert row["projection"] == "Frontal"
                assert Path(row["image_path"]).is_file()
                uids.add(row["uid"])
                files.add(row["filename"])

                values = {lbl: int(row[lbl]) for lbl in catalog_labels}
                assert all(v in (0, 1) for v in values.values())
                any_pathology = any(values[lbl] == 1 for lbl in PATHOLOGY_LABELS)
                assert values["No Finding"] == (0 if any_pathology else 1)

                for lbl, val in values.items():
                    pos_counts[lbl] += val

            split_uids[split_name] = uids
            split_files[split_name] = files
            class_counts_by_split[split_name] = pos_counts

    # 0% leakage by UID and by filename
    assert split_uids["train"].isdisjoint(split_uids["val"])
    assert split_uids["train"].isdisjoint(split_uids["test"])
    assert split_uids["val"].isdisjoint(split_uids["test"])

    assert split_files["train"].isdisjoint(split_files["val"])
    assert split_files["train"].isdisjoint(split_files["test"])
    assert split_files["val"].isdisjoint(split_files["test"])

    total_uids = sum(len(v) for v in split_uids.values())
    assert 0.68 <= len(split_uids["train"]) / total_uids <= 0.72
    assert 0.13 <= len(split_uids["val"]) / total_uids <= 0.17
    assert 0.13 <= len(split_uids["test"]) / total_uids <= 0.17

    # Every one of the 14 classes appears in train, val, and test
    for split_name in ("train", "val", "test"):
        for lbl in catalog_labels:
            assert class_counts_by_split[split_name][lbl] > 0, (
                f"{lbl} has 0 positives in {split_name}"
            )
