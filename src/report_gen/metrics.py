"""Evaluation metrics for Branch 2 VLM reports: BLEU-1..4, ROUGE-L, METEOR, and Clinical F1."""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Any

import numpy as np
from nltk.translate.bleu_score import SmoothingFunction, sentence_bleu
from rouge_score import rouge_scorer
from sklearn.metrics import f1_score

from src.classification.labeler import CANONICAL_LABELS, PATHOLOGY_LABELS, extract_14_labels
from src.report_gen.prompts import parse_report_sections

_TOKEN_RE = re.compile(r"\w+")


def _tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall((text or "").lower())


def _fallback_meteor(ref_tokens: list[str], hyp_tokens: list[str]) -> float:
    """Offline unigram harmonic F-mean fallback when NLTK WordNet is unavailable."""
    if not ref_tokens or not hyp_tokens:
        return 0.0
    ref_counts: dict[str, int] = {}
    for tok in ref_tokens:
        ref_counts[tok] = ref_counts.get(tok, 0) + 1
    matches = 0
    for tok in hyp_tokens:
        if ref_counts.get(tok, 0) > 0:
            matches += 1
            ref_counts[tok] -= 1
    if matches == 0:
        return 0.0
    precision = matches / len(hyp_tokens)
    recall = matches / len(ref_tokens)
    return (10.0 * precision * recall) / (recall + 9.0 * precision)


def _compute_meteor(ref_tokens: list[str], hyp_tokens: list[str]) -> float:
    if not ref_tokens or not hyp_tokens:
        return 0.0
    try:
        from nltk.translate.meteor_score import meteor_score

        return float(meteor_score([ref_tokens], hyp_tokens))
    except LookupError:
        return _fallback_meteor(ref_tokens, hyp_tokens)


def compute_report_metrics(
    predictions: Sequence[str],
    references: Sequence[str],
    reference_labels: Sequence[Sequence[str]] | None = None,
) -> dict[str, Any]:
    """Compute BLEU-1..4, ROUGE-L, METEOR, and Clinical Efficacy F1 over generated reports."""
    if len(predictions) != len(references):
        raise ValueError("predictions and references must have the same length.")
    if not predictions:
        return {
            "num_samples": 0,
            "bleu_1": 0.0,
            "bleu_2": 0.0,
            "bleu_3": 0.0,
            "bleu_4": 0.0,
            "rouge_l": 0.0,
            "meteor": 0.0,
            "clinical_macro_f1": 0.0,
            "clinical_micro_f1": 0.0,
            "clinical_per_class_f1": {},
        }

    smooth = SmoothingFunction().method1
    rouge = rouge_scorer.RougeScorer(["rougeL"], use_stemmer=True)

    bleu_weights = (
        (1.0, 0.0, 0.0, 0.0),
        (0.5, 0.5, 0.0, 0.0),
        (1 / 3, 1 / 3, 1 / 3, 0.0),
        (0.25, 0.25, 0.25, 0.25),
    )
    bleu_scores: list[list[float]] = [[] for _ in range(4)]
    rouge_l_scores: list[float] = []
    meteor_scores: list[float] = []

    y_true = np.zeros((len(predictions), len(CANONICAL_LABELS)), dtype=np.int32)
    y_pred = np.zeros((len(predictions), len(CANONICAL_LABELS)), dtype=np.int32)

    for idx, (pred_text, ref_text) in enumerate(zip(predictions, references, strict=True)):
        ref_toks = _tokenize(ref_text)
        hyp_toks = _tokenize(pred_text)

        if ref_toks and hyp_toks:
            for k, weights in enumerate(bleu_weights):
                bleu_scores[k].append(
                    float(
                        sentence_bleu(
                            [ref_toks],
                            hyp_toks,
                            weights=weights,
                            smoothing_function=smooth,
                        )
                    )
                )
        else:
            for k in range(4):
                bleu_scores[k].append(0.0)

        rouge_val = rouge.score(ref_text or "", pred_text or "")["rougeL"].fmeasure
        rouge_l_scores.append(float(rouge_val))
        meteor_scores.append(_compute_meteor(ref_toks, hyp_toks))

        pred_f, pred_i = parse_report_sections(pred_text)
        pred_lbl_map = extract_14_labels(findings=pred_f, impression=pred_i)
        for col, lbl in enumerate(CANONICAL_LABELS):
            y_pred[idx, col] = pred_lbl_map[lbl]

        if reference_labels is not None:
            pos_set = set(reference_labels[idx])
            has_path = any(lbl in pos_set for lbl in PATHOLOGY_LABELS)
            for col, lbl in enumerate(CANONICAL_LABELS):
                if lbl == "No Finding":
                    y_true[idx, col] = 0 if has_path else 1
                else:
                    y_true[idx, col] = 1 if lbl in pos_set else 0
        else:
            ref_f, ref_i = parse_report_sections(ref_text)
            ref_lbl_map = extract_14_labels(findings=ref_f, impression=ref_i)
            for col, lbl in enumerate(CANONICAL_LABELS):
                y_true[idx, col] = ref_lbl_map[lbl]

    per_class_f1: dict[str, float] = {}
    active_f1s: list[float] = []
    for col, lbl in enumerate(CANONICAL_LABELS):
        score = float(f1_score(y_true[:, col], y_pred[:, col], zero_division=0))
        per_class_f1[lbl] = round(score, 4)
        if y_true[:, col].sum() > 0 or y_pred[:, col].sum() > 0:
            active_f1s.append(score)

    clinical_macro_f1 = float(np.mean(active_f1s)) if active_f1s else 0.0
    clinical_micro_f1 = float(f1_score(y_true, y_pred, average="micro", zero_division=0))

    return {
        "num_samples": len(predictions),
        "bleu_1": round(float(np.mean(bleu_scores[0])), 4),
        "bleu_2": round(float(np.mean(bleu_scores[1])), 4),
        "bleu_3": round(float(np.mean(bleu_scores[2])), 4),
        "bleu_4": round(float(np.mean(bleu_scores[3])), 4),
        "rouge_l": round(float(np.mean(rouge_l_scores)), 4),
        "meteor": round(float(np.mean(meteor_scores)), 4),
        "clinical_macro_f1": round(clinical_macro_f1, 4),
        "clinical_micro_f1": round(clinical_micro_f1, 4),
        "clinical_per_class_f1": per_class_f1,
    }
