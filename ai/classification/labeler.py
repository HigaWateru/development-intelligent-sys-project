"""Negation-aware 14-label extractor mapping IU X-Ray records to MOH/CheXpert labels."""

from __future__ import annotations

import re
from collections.abc import Sequence
from pathlib import Path

import yaml

CANONICAL_LABELS: tuple[str, ...] = (
    "Atelectasis",
    "Cardiomegaly",
    "Consolidation",
    "Edema",
    "Enlarged Cardiomediastinum",
    "Fracture",
    "Lung Lesion",
    "Lung Opacity",
    "No Finding",
    "Pleural Effusion",
    "Pleural Other",
    "Pneumonia",
    "Pneumothorax",
    "Support Devices",
)

PATHOLOGY_LABELS: tuple[str, ...] = tuple(
    label for label in CANONICAL_LABELS if label != "No Finding"
)

# MeSH/Problems exact head terms or head/modifier prefixes curated in IU X-Ray.
_MESH_EXACT_RULES: dict[str, tuple[str, ...]] = {
    "Atelectasis": ("pulmonary atelectasis", "volume loss"),
    "Cardiomegaly": ("cardiomegaly",),
    "Consolidation": ("consolidation",),
    "Edema": ("pulmonary edema", "pulmonary congestion"),
    "Enlarged Cardiomediastinum": ("aortic aneurysm",),
    "Fracture": ("fractures, bone",),
    "Lung Lesion": (
        "nodule",
        "mass",
        "granuloma",
        "calcified granuloma",
        "granulomatous disease",
        "cavitation",
        "cysts",
    ),
    "Lung Opacity": (
        "opacity",
        "airspace disease",
        "infiltrate",
        "pulmonary fibrosis",
        "lung diseases, interstitial",
    ),
    "Pleural Effusion": (
        "pleural effusion",
        "hydropneumothorax",
        "hemopneumothorax",
        "hemothorax",
    ),
    "Pleural Other": ("pleura",),
    "Pneumonia": ("pneumonia",),
    "Pneumothorax": ("pneumothorax", "hydropneumothorax", "hemopneumothorax"),
    "Support Devices": (
        "catheters, indwelling",
        "tube, inserted",
        "surgical instruments",
        "implanted medical device",
        "medical device",
        "stents",
        "sutures",
        "spinal fusion",
        "foreign bodies",
    ),
}

# Qualified MeSH entries like "Cardiac Shadow/enlarged" or "Thickening/pleura/...".
_MESH_QUALIFIED_RULES: dict[str, tuple[tuple[str, str], ...]] = {
    "Cardiomegaly": (
        ("cardiac shadow", "enlarged"),
        ("cardiac shadow", "borderline"),
        ("heart", "enlarged"),
    ),
    "Enlarged Cardiomediastinum": (
        ("mediastinum", "enlarged"),
        ("mediastinum", "prominent"),
        ("mediastinum", "widened"),
        ("shift", "mediastinum"),
    ),
    "Lung Opacity": (("density", "lung"),),
    "Pleural Effusion": (("costophrenic angle", "blunted"),),
    "Pleural Other": (("thickening", "pleura"),),
}

_TEXT_PATTERNS: dict[str, tuple[re.Pattern[str], ...]] = {
    "Atelectasis": (re.compile(r"\batelecta(?:sis|tic)\b"),),
    "Cardiomegaly": (
        re.compile(r"\bcardiomegaly\b"),
        re.compile(r"\benlarged\s+(?:cardiac|heart)\b"),
        re.compile(
            r"\b(?:cardiac\s+(?:silhouette|shadow)|heart(?:\s+size)?)\s+"
            r"(?:is\s+|appears\s+|remains\s+)?"
            r"(?:mildly\s+|moderately\s+|severely\s+|borderline\s+)?enlarged\b"
        ),
    ),
    "Consolidation": (re.compile(r"\bconsolidat(?:ion|ive|ed)\b"),),
    "Edema": (
        re.compile(r"\b(?:pulmonary|interstitial|alveolar)\s+edema\b"),
        re.compile(r"\bpulmonary\s+(?:vascular\s+)?congestion\b"),
    ),
    "Enlarged Cardiomediastinum": (
        re.compile(r"\b(?:widened|enlarged|prominent)\s+(?:cardiomediastin\w*|mediastin\w*)\b"),
        re.compile(r"\bcardiomediastinal\s+widening\b"),
    ),
    "Fracture": (re.compile(r"\bfracture(?:s|d)?\b"),),
    "Lung Lesion": (
        re.compile(
            r"\b(?:pulmonary|lung)?\s*(?:nodule|mass|lesion|cavitary|cavitation|granuloma)s?\b"
        ),
    ),
    "Lung Opacity": (
        re.compile(r"\bopacit(?:y|ies)\b"),
        re.compile(r"\bair\s*space\s+disease\b"),
        re.compile(r"\binfiltrate(?:s)?\b"),
    ),
    "Pleural Effusion": (
        re.compile(r"\bpleural\s+(?:effusion(?:s)?|fluid)\b"),
        re.compile(r"\bhydropneumothorax\b"),
        re.compile(r"\bhemothorax\b"),
        re.compile(
            r"\bblunt(?:ed|ing)\s+(?:of\s+the\s+)?(?:left\s+|right\s+|bilateral\s+)?costophrenic\b"
        ),
    ),
    "Pleural Other": (
        re.compile(r"\bpleural\s+(?:thickening|plaque|plaques|calcification)\b"),
    ),
    "Pneumonia": (re.compile(r"\bpneumonia\b"),),
    "Pneumothorax": (
        re.compile(r"\bpneumothorax\b"),
        re.compile(r"\bhydropneumothorax\b"),
        re.compile(r"\bhemopneumothorax\b"),
    ),
    "Support Devices": (
        re.compile(r"\bpacemaker\b"),
        re.compile(r"\bdefibrillator\b"),
        re.compile(r"\bpicc\b"),
        re.compile(r"\bcatheter\b"),
        re.compile(r"\b(?:chest|endotracheal|ng|nasogastric|feeding)\s+tube\b"),
        re.compile(r"\bstent(?:s)?\b"),
        re.compile(r"\bsternotomy\b"),
        re.compile(r"\bsurgical\s+clip(?:s)?\b"),
        re.compile(r"\bport-a-cath\b"),
    ),
}

_CLAUSE_SPLIT_RE = re.compile(r"[.;\n]+|\bbut\b")
_PRE_NEGATION_RE = re.compile(
    r"\b(?:no|not|without|negative\s+for|free\s+of|free\s+from|clear(?:ed)?\s+of|"
    r"absence\s+of|absent|rule(?:d)?\s+out|exclude(?:d)?|unlikely|neither|nor|resolved)\b"
)
_POST_NEGATION_RE = re.compile(
    r"\b(?:not\s+(?:seen|identified|present|evident|detected)|is\s+absent|are\s+absent|resolved)\b"
)


def load_catalog_labels(catalog_path: Path) -> list[str]:
    """Load and validate the 14 canonical labels from ``configs/moh_catalog.yaml``."""
    with catalog_path.open("r", encoding="utf-8") as fh:
        raw = yaml.safe_load(fh)
    labels = [entry["ai_label"] for entry in raw.get("pathologies", [])]
    if tuple(labels) != CANONICAL_LABELS:
        raise ValueError(
            f"Catalog labels {labels} do not match canonical 14 labels {list(CANONICAL_LABELS)}"
        )
    return labels


def _is_negated_in_clause(clause: str, match_start: int, match_end: int) -> bool:
    """Return True if a matched clinical mention is negated within its local clause."""
    before = clause[:match_start]
    # Check pre-negation across the local clause (e.g., "no pneumothorax, or effusion"),
    # stopping if an explicit contrast cue reverses polarity before the match.
    if _PRE_NEGATION_RE.search(before):
        # Reset if an explicit positive verb/delimiter precedes the match after the negation cue.
        last_neg = None
        for m in _PRE_NEGATION_RE.finditer(before):
            last_neg = m
        if last_neg is not None:
            between = before[last_neg.end() :]
            if not re.search(r"\b(?:however|although|except|with\s+new)\b", between):
                return True

    after = clause[match_end : match_end + 48]
    return bool(_POST_NEGATION_RE.search(after))


def _extract_mesh_labels(mesh_text: str, problems_text: str) -> set[str]:
    """Extract positive pathology labels from curated IU X-Ray MeSH & Problems fields."""
    positives: set[str] = set()

    mesh_entries = [p.strip().lower() for p in (mesh_text or "").split(";") if p.strip()]
    prob_entries = [p.strip().lower() for p in (problems_text or "").split(";") if p.strip()]

    for entry in mesh_entries:
        parts = [p.strip() for p in entry.split("/") if p.strip()]
        if not parts:
            continue
        head = parts[0]
        if head in ("normal", "no indexing"):
            continue
        for label, heads in _MESH_EXACT_RULES.items():
            if head in heads:
                positives.add(label)
        for label, pairs in _MESH_QUALIFIED_RULES.items():
            for req_head, req_mod in pairs:
                if head == req_head and any(req_mod in mod for mod in parts[1:]):
                    positives.add(label)

    for entry in prob_entries:
        if entry in ("normal", "no indexing"):
            continue
        for label, heads in _MESH_EXACT_RULES.items():
            if entry in heads:
                positives.add(label)

    return positives


def _extract_text_labels(findings: str, impression: str) -> set[str]:
    """Extract positive pathology labels from findings and impression with negation filtering."""
    positives: set[str] = set()
    combined = f"{findings or ''}\n{impression or ''}".lower()
    if not combined.strip():
        return positives

    for clause in _CLAUSE_SPLIT_RE.split(combined):
        clause = clause.strip()
        if not clause:
            continue
        for label, patterns in _TEXT_PATTERNS.items():
            for pattern in patterns:
                for match in pattern.finditer(clause):
                    if not _is_negated_in_clause(clause, match.start(), match.end()):
                        positives.add(label)
                        break
                if label in positives:
                    break
    return positives


def extract_14_labels(
    *,
    mesh: str = "",
    problems: str = "",
    findings: str = "",
    impression: str = "",
    labels: Sequence[str] = CANONICAL_LABELS,
) -> dict[str, int]:
    """Return binary ``0/1`` predictions for all 14 canonical MOH/CheXpert labels."""
    mesh_pos = _extract_mesh_labels(mesh, problems)
    text_pos = _extract_text_labels(findings, impression)
    positive_pathologies = (mesh_pos | text_pos) & set(PATHOLOGY_LABELS)

    result = {label: (1 if label in positive_pathologies else 0) for label in labels}
    if "No Finding" in result:
        has_any_pathology = any(result[lbl] == 1 for lbl in PATHOLOGY_LABELS)
        result["No Finding"] = 0 if has_any_pathology else 1
    return result
