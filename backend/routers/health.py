import time

import psutil
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from backend.core.schemas import HealthResponse, ReadyResponse

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse)
async def health_check(request: Request) -> HealthResponse:
    started_at: float = request.app.state.started_at
    settings = request.app.state.settings
    return HealthResponse(
        status="alive",
        uptime_s=round(time.monotonic() - started_at, 2),
        version=settings.app_version,
    )


@router.get("/ready", response_model=ReadyResponse)
async def readiness_check(request: Request) -> JSONResponse:
    settings = request.app.state.settings
    engine = request.app.state.engine
    store = request.app.state.store
    queue_guard = request.app.state.queue_guard

    eng_health = engine.health()
    db_ready = bool(store.is_ready)
    vlm_ok = (not settings.enable_vlm) or eng_health.vlm_ready
    all_ready = eng_health.classifier_ready and db_ready and vlm_ok

    ram_mb = round(psutil.Process().memory_info().rss / (1024.0 * 1024.0), 1)
    payload = ReadyResponse(
        status="ready" if all_ready else "not_ready",
        classifier_ready=eng_health.classifier_ready,
        vlm_enabled=settings.enable_vlm,
        vlm_ready=eng_health.vlm_ready,
        db_ready=db_ready,
        queue_depth=queue_guard.queue_depth,
        device=eng_health.device,
        ram_used_mb=ram_mb,
        engine_mode=settings.engine_mode,
    )
    return JSONResponse(
        status_code=200 if all_ready else 503,
        content=payload.model_dump(),
    )
