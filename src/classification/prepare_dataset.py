"""Prepare and leak-free split the IU X-Ray dataset aligned to 14 MOH labels."""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from src.classification.labeler import CANONICAL_LABELS, extract_14_labels, load_catalog_labels


@dataclass(frozen=True)
class PreparedRecord:
    uid: str
    filename: str
    image_path: str
    projection: str
    findings: str
    impression: str
    labels: dict[str, int]


def load_and_merge_iuxray(
    *,
    reports_csv: Path,
    projections_csv: Path,
    images_dir: Path,
    catalog_path: Path,
    projection_filter: str = "Frontal",
) -> tuple[list[PreparedRecord], dict[str, int]]:
    """Join reports + projections by ``uid``, filter Frontal views, verify PNG files, and label."""
    labels = load_catalog_labels(catalog_path)

    reports_by_uid: dict[str, dict[str, str]] = {}
    with reports_csv.open("r", encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            uid = str(row["uid"]).strip()
            reports_by_uid[uid] = row

    existing_images = {p.name for p in images_dir.iterdir() if p.is_file()}

    records: list[PreparedRecord] = []
    stats = {
        "total_projection_rows": 0,
        "non_matching_projection": 0,
        "missing_report_uid": 0,
        "missing_image_file": 0,
        "kept_records": 0,
    }

    with projections_csv.open("r", encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            stats["total_projection_rows"] += 1
            projection = str(row.get("projection", "")).strip()
            if projection.lower() != projection_filter.lower():
                stats["non_matching_projection"] += 1
                continue

            uid = str(row["uid"]).strip()
            report = reports_by_uid.get(uid)
            if report is None:
                stats["missing_report_uid"] += 1
                continue

            filename = str(row["filename"]).strip()
            if filename not in existing_images:
                stats["missing_image_file"] += 1
                continue

            findings = (report.get("findings") or "").strip()
            impression = (report.get("impression") or "").strip()
            label_vec = extract_14_labels(
                mesh=report.get("MeSH") or "",
                problems=report.get("Problems") or "",
                findings=findings,
                impression=impression,
                labels=labels,
            )

            records.append(
                PreparedRecord(
                    uid=uid,
                    filename=filename,
                    image_path=(images_dir / filename).as_posix(),
                    projection=projection,
                    findings=findings,
                    impression=impression,
                    labels=label_vec,
                )
            )
            stats["kept_records"] += 1

    return records, stats


def split_records_by_uid(
    records: list[PreparedRecord],
    *,
    ratios: tuple[float, float, float] = (0.70, 0.15, 0.15),
    seed: int = 42,
    labels: tuple[str, ...] = CANONICAL_LABELS,
) -> dict[str, list[PreparedRecord]]:
    """Split records into train/val/test grouped strictly by ``uid`` with iterative stratification.

    Every ``uid`` (patient/study) is assigned to exactly one split, ensuring 0% data leakage
    across splits while preserving multi-label class balance for rare findings.
    """
    if len(ratios) != 3 or not np.isclose(sum(ratios), 1.0, atol=1e-6):
        raise ValueError(f"Split ratios must sum to 1.0, got {ratios}")
    if not records:
        return {"train": [], "val": [], "test": []}

    split_names = ("train", "val", "test")
    by_uid: dict[str, list[PreparedRecord]] = defaultdict(list)
    for rec in records:
        by_uid[rec.uid].append(rec)

    uids = sorted(by_uid.keys())
    rng = np.random.default_rng(seed)
    perm = rng.permutation(len(uids))
    uids = [uids[i] for i in perm]

    num_uids = len(uids)
    # Build (num_uids, num_labels) binary matrix at study level.
    uid_matrix = np.zeros((num_uids, len(labels)), dtype=np.float64)
    for idx, uid in enumerate(uids):
        first_labels = by_uid[uid][0].labels
        for col, lbl in enumerate(labels):
            uid_matrix[idx, col] = float(first_labels[lbl])

    desired_uid_counts = np.array(ratios, dtype=np.float64) * num_uids
    desired_label_counts = np.outer(np.array(ratios, dtype=np.float64), uid_matrix.sum(axis=0))

    remaining_uid_counts = desired_uid_counts.copy()
    remaining_label_counts = desired_label_counts.copy()

    assigned: dict[str, str] = {}
    unassigned = set(range(num_uids))

    # Iterative stratification: always assign studies carrying the currently rarest positive label.
    while unassigned:
        unassigned_idx = sorted(unassigned)
        col_sums = uid_matrix[unassigned_idx].sum(axis=0)
        positive_cols = np.where(col_sums > 0)[0]

        if len(positive_cols) > 0:
            min_count = col_sums[positive_cols].min()
            candidate_cols = positive_cols[col_sums[positive_cols] == min_count]
            target_col = int(candidate_cols[0])
            candidate_rows = [i for i in unassigned_idx if uid_matrix[i, target_col] > 0]
        else:
            target_col = -1
            candidate_rows = unassigned_idx

        for row_idx in candidate_rows:
            if target_col >= 0:
                scores = remaining_label_counts[:, target_col].copy()
            else:
                scores = remaining_uid_counts.copy()

            max_score = scores.max()
            tied_splits = np.where(np.isclose(scores, max_score, atol=1e-9))[0]
            if len(tied_splits) > 1:
                cap_scores = remaining_uid_counts[tied_splits]
                max_cap = cap_scores.max()
                tied_splits = tied_splits[np.isclose(cap_scores, max_cap, atol=1e-9)]
            chosen_split = (
                int(tied_splits[0]) if len(tied_splits) == 1 else int(rng.choice(tied_splits))
            )

            assigned[uids[row_idx]] = split_names[chosen_split]
            remaining_uid_counts[chosen_split] -= 1.0
            remaining_label_counts[chosen_split] -= uid_matrix[row_idx]
            unassigned.remove(row_idx)

    splits: dict[str, list[PreparedRecord]] = {name: [] for name in split_names}
    for rec in records:
        splits[assigned[rec.uid]].append(rec)
    return splits


def write_split_csv(
    records: list[PreparedRecord],
    output_path: Path,
    labels: tuple[str, ...] = CANONICAL_LABELS,
) -> None:
    """Write a prepared split to CSV with canonical columns."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = ["uid", "filename", "image_path", "projection", "findings", "impression", *labels]
    with output_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for rec in records:
            row: dict[str, str | int] = {
                "uid": rec.uid,
                "filename": rec.filename,
                "image_path": rec.image_path,
                "projection": rec.projection,
                "findings": rec.findings,
                "impression": rec.impression,
            }
            for lbl in labels:
                row[lbl] = rec.labels[lbl]
            writer.writerow(row)


def summarize_splits(
    splits: dict[str, list[PreparedRecord]],
    labels: tuple[str, ...] = CANONICAL_LABELS,
) -> dict[str, object]:
    """Compute per-split image counts, unique UIDs, and per-label positive counts."""
    summary: dict[str, object] = {}
    for split_name, recs in splits.items():
        uids = {r.uid for r in recs}
        label_counts = {lbl: sum(r.labels[lbl] for r in recs) for lbl in labels}
        uid_first = {}
        for r in recs:
            uid_first.setdefault(r.uid, r)
        uid_label_counts = {
            lbl: sum(r.labels[lbl] for r in uid_first.values()) for lbl in labels
        }
        summary[split_name] = {
            "num_images": len(recs),
            "num_uids": len(uids),
            "image_positive_counts": label_counts,
            "uid_positive_counts": uid_label_counts,
        }
    return summary


def run_pipeline(
    *,
    dataset_dir: Path = Path("dataset"),
    output_dir: Path = Path("data/processed"),
    catalog_path: Path = Path("configs/moh_catalog.yaml"),
    ratios: tuple[float, float, float] = (0.70, 0.15, 0.15),
    seed: int = 42,
) -> dict[str, object]:
    """Execute end-to-end IU X-Ray preparation and write train/val/test CSVs."""
    records, ingest_stats = load_and_merge_iuxray(
        reports_csv=dataset_dir / "indiana_reports.csv",
        projections_csv=dataset_dir / "indiana_projections.csv",
        images_dir=dataset_dir / "images" / "images_normalized",
        catalog_path=catalog_path,
    )
    splits = split_records_by_uid(records, ratios=ratios, seed=seed)

    for split_name, recs in splits.items():
        write_split_csv(recs, output_dir / f"{split_name}.csv")

    summary = {
        "seed": seed,
        "ratios": list(ratios),
        "ingest": ingest_stats,
        "splits": summarize_splits(splits),
    }
    summary_path = output_dir / "split_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare leak-free IU X-Ray 14-label splits.")
    parser.add_argument("--dataset-dir", type=Path, default=Path("dataset"))
    parser.add_argument("--output-dir", type=Path, default=Path("data/processed"))
    parser.add_argument("--catalog-path", type=Path, default=Path("configs/moh_catalog.yaml"))
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    summary = run_pipeline(
        dataset_dir=args.dataset_dir,
        output_dir=args.output_dir,
        catalog_path=args.catalog_path,
        seed=args.seed,
    )
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
