"""Pluggable Qwen2.5-VL streaming runner conforming to Backend `VlmRunnerProtocol`."""

from __future__ import annotations

import io
import json
import re
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from PIL import Image

from ai.report_gen.prompts import (
    DEFAULT_SYSTEM_PROMPT,
    build_user_prompt,
    format_hints_from_predictions,
)
from backend.core.logging import get_logger
from backend.core.schemas import DiseasePrediction, ReportStreamChunk

logger = get_logger(__name__)

_HEADER_PREFIX_RE = re.compile(
    r"^\s*(?:\*{1,2})?\s*(findings|impression)\s*(?::\s*\*{1,2}|\*{1,2}\s*:|:)\s*",
    re.IGNORECASE,
)


class QwenVlmRunner:
    """Streams `Findings:` and `Impression:` tokens from exported Qwen2.5-VL weights."""

    def __init__(
        self,
        vlm_dir: Path,
        *,
        use_4bit: bool = True,
        min_pixels: int = 128 * 28 * 28,
        max_pixels: int = 384 * 28 * 28,
    ) -> None:
        self._vlm_dir = Path(vlm_dir)
        self._model_dir = self._vlm_dir / "model_4bit"
        self._use_4bit = use_4bit
        self._min_pixels = min_pixels
        self._max_pixels = max_pixels

        self._model: Any = None
        self._processor: Any = None
        self._max_new_tokens: int = 256
        self._repetition_penalty: float = 1.1
        self._prompt_template: str | None = None

    @property
    def is_ready(self) -> bool:
        return self._model is not None and self._processor is not None

    @property
    def model_name(self) -> str:
        return "Qwen2.5-VL-3B-Instruct-LoRA"

    @property
    def runtime(self) -> str:
        return "transformers"

    def load(self) -> None:
        if not self._model_dir.exists():
            logger.warning("VLM model directory not found: %s", self._model_dir)
            return

        gen_cfg_path = self._vlm_dir / "generation_config.json"
        if gen_cfg_path.exists():
            cfg = json.loads(gen_cfg_path.read_text(encoding="utf-8"))
            self._max_new_tokens = int(cfg.get("max_new_tokens", 256))
            self._repetition_penalty = float(cfg.get("repetition_penalty", 1.1))

        prompt_path = self._vlm_dir / "prompt_template.txt"
        if prompt_path.exists():
            self._prompt_template = prompt_path.read_text(encoding="utf-8").strip()

        from ai.report_gen.qwen_vl import load_qwen_vl_model

        self._model, self._processor = load_qwen_vl_model(
            self._model_dir,
            use_4bit=self._use_4bit,
            min_pixels=self._min_pixels,
            max_pixels=self._max_pixels,
            for_training=False,
        )
        self._model.eval()
        logger.info("Loaded Qwen2.5-VL runner from %s", self._model_dir)

    def _build_prompt(self, classification_hints: list[DiseasePrediction] | None) -> str:
        hints = (
            format_hints_from_predictions(classification_hints)
            if classification_hints
            else None
        )
        if self._prompt_template and hints:
            return self._prompt_template.format(classifier_hints=", ".join(hints))
        return build_user_prompt(hints, guided=bool(hints))

    def stream_report(
        self,
        image_bytes: bytes,
        classification_hints: list[DiseasePrediction] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[ReportStreamChunk]:
        if not self.is_ready:
            return

        import torch
        from qwen_vl_utils import process_vision_info
        from transformers import StoppingCriteria, StoppingCriteriaList, TextIteratorStreamer

        from ai.report_gen.qwen_vl import build_qwen_messages

        class _CancelCriteria(StoppingCriteria):
            def __call__(self, input_ids: torch.LongTensor, scores: Any, **kwargs: Any) -> bool:
                return bool(cancel_event is not None and cancel_event.is_set())

        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb = img.convert("RGB")

        user_prompt = self._build_prompt(classification_hints)
        messages = build_qwen_messages(rgb, user_prompt, system_prompt=DEFAULT_SYSTEM_PROMPT)

        self._processor.tokenizer.padding_side = "left"
        prompt_text = self._processor.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True
        )
        img_inputs, _ = process_vision_info(messages)
        inputs = self._processor(
            text=[prompt_text],
            images=img_inputs if img_inputs else None,
            padding=True,
            return_tensors="pt",
        )
        device = next(self._model.parameters()).device
        inputs = {k: v.to(device) if isinstance(v, torch.Tensor) else v for k, v in inputs.items()}

        streamer = TextIteratorStreamer(
            self._processor.tokenizer,
            skip_prompt=True,
            skip_special_tokens=True,
        )
        gen_kwargs = {
            **inputs,
            "streamer": streamer,
            "max_new_tokens": self._max_new_tokens,
            "do_sample": False,
            "repetition_penalty": self._repetition_penalty,
            "stopping_criteria": StoppingCriteriaList([_CancelCriteria()]),
        }

        thread = threading.Thread(target=self._model.generate, kwargs=gen_kwargs, daemon=True)
        thread.start()

        yield from iter_section_chunks(streamer, cancel_event=cancel_event)
        thread.join(timeout=2.0)


def iter_section_chunks(
    token_stream: Iterator[str],
    *,
    cancel_event: threading.Event | None = None,
) -> Iterator[ReportStreamChunk]:
    """Route raw streamed tokens into ``findings`` and ``impression`` `ReportStreamChunk`s."""
    current_section: str = "findings"
    buffer = ""

    for token in token_stream:
        if cancel_event is not None and cancel_event.is_set():
            return
        if not token:
            continue
        buffer += token

        # Hold back only when buffer could still be completing a section header.
        if len(buffer) < 20 and ":" not in buffer and "\n" not in buffer:
            continue

        m = _HEADER_PREFIX_RE.match(buffer)
        if m:
            current_section = m.group(1).lower()
            buffer = buffer[m.end() :]
            if not buffer:
                continue

        # Check if an inline "\nImpression:" header started inside the buffer.
        imp_idx = buffer.lower().find("impression:")
        if imp_idx > 0:
            prefix = buffer[:imp_idx]
            if prefix:
                yield ReportStreamChunk(
                    section=current_section, token=prefix, is_final=False  # type: ignore[arg-type]
                )
            current_section = "impression"
            buffer = buffer[imp_idx + len("impression:") :].lstrip(" \t*")
            if not buffer:
                continue

        yield ReportStreamChunk(
            section=current_section, token=buffer, is_final=False  # type: ignore[arg-type]
        )
        buffer = ""

    if cancel_event is not None and cancel_event.is_set():
        return

    if buffer:
        m = _HEADER_PREFIX_RE.match(buffer)
        if m:
            current_section = m.group(1).lower()
            buffer = buffer[m.end() :]
        if buffer:
            yield ReportStreamChunk(
                section=current_section, token=buffer, is_final=False  # type: ignore[arg-type]
            )

    yield ReportStreamChunk(section=current_section, token="", is_final=True)  # type: ignore[arg-type]
