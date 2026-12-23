"""Multi-label evaluation metrics and validation-set threshold optimization."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
from sklearn.metrics import f1_score, roc_auc_score


def optimize_thresholds(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    labels: Sequence[str],
    *,
    grid: np.ndarray | None = None,
) -> dict[str, float]:
    """Find per-class probability thresholds maximizing F1 on the validation set."""
    candidates = grid if grid is not None else np.arange(0.10, 0.91, 0.02)
    thresholds: dict[str, float] = {}

    for col, label in enumerate(labels):
        yt = y_true[:, col]
        yp = y_prob[:, col]
        if yt.sum() < 1:
            thresholds[label] = 0.5
            continue

        best_thr = 0.5
        best_f1 = -1.0
        for thr in candidates:
            preds = (yp >= thr).astype(np.int32)
            score = float(f1_score(yt, preds, zero_division=0))
            near_tie = np.isclose(score, best_f1) and abs(thr - 0.5) < abs(best_thr - 0.5)
            if score > best_f1 or near_tie:
                best_f1 = score
                best_thr = float(thr)
        thresholds[label] = round(best_thr, 2)

    return thresholds


def compute_multilabel_metrics(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    labels: Sequence[str],
    thresholds: dict[str, float] | None = None,
) -> dict[str, object]:
    """Compute per-class and macro AUC-ROC and F1 scores."""
    thr_map = thresholds or {lbl: 0.5 for lbl in labels}
    per_class_auc: dict[str, float | None] = {}
    per_class_f1: dict[str, float] = {}

    valid_aucs: list[float] = []
    f1_values: list[float] = []

    for col, label in enumerate(labels):
        yt = y_true[:, col]
        yp = y_prob[:, col]

        if len(np.unique(yt)) >= 2:
            auc = float(roc_auc_score(yt, yp))
            per_class_auc[label] = round(auc, 4)
            valid_aucs.append(auc)
        else:
            per_class_auc[label] = None

        thr = float(thr_map.get(label, 0.5))
        preds = (yp >= thr).astype(np.int32)
        f1 = float(f1_score(yt, preds, zero_division=0))
        per_class_f1[label] = round(f1, 4)
        f1_values.append(f1)

    macro_auc = round(float(np.mean(valid_aucs)), 4) if valid_aucs else 0.0
    macro_f1 = round(float(np.mean(f1_values)), 4) if f1_values else 0.0

    return {
        "macro_auc": macro_auc,
        "macro_f1": macro_f1,
        "per_class_auc": per_class_auc,
        "per_class_f1": per_class_f1,
    }
