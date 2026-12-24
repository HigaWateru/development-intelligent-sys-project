import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from backend.core.errors import AppError, ErrorCode


class InferenceQueueGuard:
    """Single-worker concurrency guard (`Semaphore(1)` + bounded queue) per docs/spec.md.

    Prevents concurrent GPU/RAM spikes on edge devices (e.g., Jetson Orin Nano Super 8GB).
    """

    def __init__(self, max_queue_size: int = 3) -> None:
        self._max_queue_size = max(1, max_queue_size)
        self._semaphore = asyncio.Semaphore(1)
        self._lock = asyncio.Lock()
        self._in_flight = 0

    @property
    def queue_depth(self) -> int:
        return self._in_flight

    @asynccontextmanager
    async def acquire(self) -> AsyncIterator[None]:
        async with self._lock:
            if self._in_flight >= self._max_queue_size:
                raise AppError(
                    ErrorCode.QUEUE_FULL,
                    "Inference queue is full. Please retry shortly.",
                    status_code=429,
                    headers={"Retry-After": "2"},
                )
            self._in_flight += 1

        try:
            async with self._semaphore:
                yield
        finally:
            async with self._lock:
                self._in_flight -= 1
