import logging
import sys
from typing import Any


def configure_logging(level: str = "INFO") -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        stream=sys.stdout,
        force=True,
    )


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)


def format_log_fields(**fields: Any) -> str:
    """Format non-PHI structured key=value fields for operational logging."""
    return " ".join(f"{k}={v}" for k, v in fields.items() if v is not None)
