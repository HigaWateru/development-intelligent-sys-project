"""AI Track - Branch 2: Radiology Report Generation via VLM LoRA (`ENABLE_VLM=true`)."""

from src.report_gen.prompts import (
    DEFAULT_SYSTEM_PROMPT,
    build_user_prompt,
    format_hints_from_predictions,
    format_target_report,
    parse_report_sections,
)

__all__ = [
    "DEFAULT_SYSTEM_PROMPT",
    "build_user_prompt",
    "format_hints_from_predictions",
    "format_target_report",
    "parse_report_sections",
]
