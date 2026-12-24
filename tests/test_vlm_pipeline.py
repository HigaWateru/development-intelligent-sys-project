"""Unit tests for Branch 2 VLM evaluation metrics and streaming runner integration."""

from __future__ import annotations

import threading

import pytest

transformers = pytest.importorskip("transformers")
peft = pytest.importorskip("peft")
rouge_score = pytest.importorskip("rouge_score")
nltk = pytest.importorskip("nltk")

from ai.report_gen.metrics import compute_report_metrics  # noqa: E402
from ai.report_gen.runner import QwenVlmRunner, iter_section_chunks  # noqa: E402
from backend.core.schemas import DiseasePrediction  # noqa: E402


def test_compute_report_metrics_scores_language_and_clinical_f1() -> None:
    preds = [
        "Findings:\nMild cardiomegaly and small right pleural effusion.\n\n"
        "Impression:\nCardiomegaly and right pleural effusion.",
        "Findings:\nLungs are clear without pneumothorax or effusion.\n\n"
        "Impression:\nNo acute cardiopulmonary abnormality.",
    ]
    refs = [
        "Findings:\nCardiomegaly with small right pleural effusion.\n\n"
        "Impression:\nCardiomegaly and pleural effusion.",
        "Findings:\nClear lungs, normal heart size.\n\n"
        "Impression:\nNo acute cardiopulmonary disease.",
    ]
    ref_labels = [
        ["Cardiomegaly", "Pleural Effusion"],
        ["No Finding"],
    ]

    metrics = compute_report_metrics(preds, refs, reference_labels=ref_labels)
    assert metrics["num_samples"] == 2
    assert metrics["bleu_1"] > 0.3
    assert metrics["rouge_l"] > 0.4
    assert metrics["meteor"] > 0.3
    assert metrics["clinical_macro_f1"] == 1.0
    assert metrics["clinical_micro_f1"] == 1.0


def test_iter_section_chunks_splits_sections_and_honors_cancel() -> None:
    tokens = iter(
        [
            "Findings:\n",
            "Heart size ",
            "is enlarged.\n",
            "Impression:\n",
            "Cardiomegaly.",
        ]
    )
    chunks = list(iter_section_chunks(tokens))
    assert chunks[-1].is_final is True
    findings_txt = "".join(c.token for c in chunks if c.section == "findings")
    impression_txt = "".join(c.token for c in chunks if c.section == "impression")
    assert "Heart size is enlarged." in findings_txt
    assert "Cardiomegaly." in impression_txt

    cancel = threading.Event()
    cancel.set()
    aborted = list(iter_section_chunks(iter(["Findings:\n", "Should stop"]), cancel_event=cancel))
    assert aborted == []


def test_qwen_runner_prompt_building_without_weights(tmp_path) -> None:
    runner = QwenVlmRunner(vlm_dir=tmp_path)
    assert runner.is_ready is False
    assert runner.model_name == "Qwen2.5-VL-3B-Instruct-LoRA"
    assert runner.runtime == "transformers"
    prompt = runner._build_prompt(
        [DiseasePrediction(label="Cardiomegaly", probability=0.91, threshold=0.56, positive=True)]
    )
    assert "Cardiomegaly" in prompt
