from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import StreamingResponse

from backend.core.schemas import DiagnoseResponse

router = APIRouter(prefix="/api/v1", tags=["Diagnosis"])


@router.post("/diagnose", response_model=DiagnoseResponse)
async def diagnose(
    request: Request,
    file: UploadFile = File(...),
    ma_lk: str | None = Form(default=None),
    patient_id: str | None = Form(default=None),
    ma_dich_vu: str | None = Form(default=None),
    include_heatmap: bool = Form(default=True),
    generate_report: bool = Form(default=True),
    use_guided_prompt: bool = Form(default=True),
    include_fhir: bool = Form(default=False),
) -> DiagnoseResponse:
    file_bytes = await file.read()
    service = request.app.state.diagnosis_service
    request_id = getattr(request.state, "request_id", None)
    return await service.diagnose(
        filename=file.filename or "image.png",
        file_bytes=file_bytes,
        ma_lk=ma_lk,
        patient_id=patient_id,
        ma_dich_vu=ma_dich_vu,
        include_heatmap=include_heatmap,
        generate_report=generate_report,
        use_guided_prompt=use_guided_prompt,
        include_fhir=include_fhir,
        request_id=request_id,
    )


@router.post("/diagnose/stream")
async def diagnose_stream(
    request: Request,
    file: UploadFile = File(...),
    ma_lk: str | None = Form(default=None),
    patient_id: str | None = Form(default=None),
    ma_dich_vu: str | None = Form(default=None),
    include_heatmap: bool = Form(default=True),
    generate_report: bool = Form(default=True),
    use_guided_prompt: bool = Form(default=True),
) -> StreamingResponse:
    file_bytes = await file.read()
    service = request.app.state.diagnosis_service
    request_id = getattr(request.state, "request_id", None)

    event_gen = service.diagnose_stream(
        request=request,
        filename=file.filename or "image.png",
        file_bytes=file_bytes,
        ma_lk=ma_lk,
        patient_id=patient_id,
        ma_dich_vu=ma_dich_vu,
        include_heatmap=include_heatmap,
        generate_report=generate_report,
        use_guided_prompt=use_guided_prompt,
        request_id=request_id,
    )
    return StreamingResponse(
        event_gen,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
