import base64
import json
import threading
from collections.abc import Iterator

import httpx

from backend.core.logging import get_logger
from backend.core.schemas import DiseasePrediction, ReportStreamChunk
from backend.pipeline.report_parser import StreamingSectionTracker, build_vlm_prompt

logger = get_logger(__name__)

DEFAULT_VLM_PROMPT = (
    "You are an experienced chest radiologist. Analyze this frontal chest X-ray and "
    "write a concise structured report with exactly two sections:\n"
    "Findings: ...\n"
    "Impression: ...\n"
    "Classifier hints (screening aid only): {classifier_hints}"
)


class OpenAICompatibleVlmRunner:
    """Streams radiology reports from an OpenAI-compatible VLM server.

    Compatible out of the box with:
      - MLC-LLM (`mlc_llm serve`)
      - llama.cpp (`llama-server` with mmproj)
      - vLLM (`vllm serve`)
      - Ollama (`/v1` endpoint)
    """

    def __init__(
        self,
        api_url: str,
        model_name: str = "InternVL2.5-1B-LoRA-4bit",
        api_key: str = "EMPTY",
        prompt_template: str | None = None,
        max_new_tokens: int = 256,
        temperature: float = 0.2,
        timeout_s: float = 60.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_url = api_url.rstrip("/")
        self._model_name = model_name
        self._api_key = api_key
        self._prompt_template = prompt_template or DEFAULT_VLM_PROMPT
        self._max_new_tokens = max_new_tokens
        self._temperature = temperature
        self._timeout_s = timeout_s
        self._transport = transport
        self._ready = False

    @property
    def is_ready(self) -> bool:
        return self._ready

    @property
    def model_name(self) -> str:
        return self._model_name

    @property
    def runtime(self) -> str:
        return "openai-compatible"

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }

    def health_check(self) -> bool:
        """Probe `/models` on the VLM sidecar to update readiness."""
        url = f"{self._api_url}/models"
        try:
            with httpx.Client(timeout=5.0, transport=self._transport) as client:
                resp = client.get(url, headers=self._headers())
                self._ready = resp.status_code == 200
        except Exception as exc:
            logger.warning("VLM sidecar health check failed (%s): %s", url, exc)
            self._ready = False
        return self._ready

    def mark_ready(self, ready: bool = True) -> None:
        self._ready = ready

    def stream_report(
        self,
        image_bytes: bytes,
        classification_hints: list[DiseasePrediction] | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[ReportStreamChunk]:
        b64_img = base64.b64encode(image_bytes).decode("ascii")
        prompt = build_vlm_prompt(self._prompt_template, classification_hints)

        payload = {
            "model": self._model_name,
            "stream": True,
            "max_tokens": self._max_new_tokens,
            "temperature": self._temperature,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/png;base64,{b64_img}"},
                        },
                    ],
                }
            ],
        }

        url = f"{self._api_url}/chat/completions"
        tracker = StreamingSectionTracker()

        with httpx.Client(timeout=self._timeout_s, transport=self._transport) as client:
            with client.stream("POST", url, headers=self._headers(), json=payload) as resp:
                resp.raise_for_status()
                for raw_line in resp.iter_lines():
                    if cancel_event and cancel_event.is_set():
                        return
                    line = raw_line.strip()
                    if not line or not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        chunk_json = json.loads(data_str)
                    except json.JSONDecodeError:
                        continue

                    choices = chunk_json.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    content = delta.get("content")
                    if not content:
                        continue

                    yield from tracker.push(content)

        if not (cancel_event and cancel_event.is_set()):
            yield from tracker.flush()
