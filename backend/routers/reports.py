import json
from typing import Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from backend.core.errors import AppError, ErrorCode
from backend.core.schemas import MohReportRecord, ReportListResponse, ReviewRequest
from backend.standards.fhir_exporter import export_fhir_r4_bundle

router = APIRouter(prefix="/api/v1/reports", tags=["MOH Reports & Export"])


@router.get("", response_model=ReportListResponse)
async def list_reports(
    request: Request,
    status: str | None = Query(default=None),
    ma_lk: str | None = Query(default=None),
    patient_id: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> ReportListResponse:
    return await request.app.state.store.list_reports(
        status=status,
        ma_lk=ma_lk,
        patient_id=patient_id,
        limit=limit,
        offset=offset,
    )


@router.get("/{report_id}", response_model=MohReportRecord)
async def get_report(request: Request, report_id: str) -> MohReportRecord:
    record = await request.app.state.store.get_report(report_id)
    if record is None:
        raise AppError(
            ErrorCode.REPORT_NOT_FOUND,
            f"Report '{report_id}' not found.",
            status_code=404,
        )
    return record


@router.patch("/{report_id}/review", response_model=MohReportRecord)
async def review_report(
    request: Request,
    report_id: str,
    payload: ReviewRequest,
) -> MohReportRecord:
    updated = await request.app.state.store.review_report(report_id, payload)
    if updated is None:
        raise AppError(
            ErrorCode.REPORT_NOT_FOUND,
            f"Report '{report_id}' not found.",
            status_code=404,
        )
    return updated


@router.get("/{report_id}/export")
async def export_report(
    request: Request,
    report_id: str,
    format: Literal["xml130", "fhir_json"] = Query(default="xml130"),
    allow_preliminary: bool = Query(default=False),
) -> Response:
    record = await request.app.state.store.get_report(report_id)
    if record is None:
        raise AppError(
            ErrorCode.REPORT_NOT_FOUND,
            f"Report '{report_id}' not found.",
            status_code=404,
        )

    headers: dict[str, str] = {"X-Report-Status": record.status}

    if format == "xml130":
        if (record.status == "preliminary" or not record.ma_bs_doc_kq.strip()) and (
            not allow_preliminary
        ):
            raise AppError(
                ErrorCode.REPORT_NOT_FINALIZED,
                "Report must be reviewed and finalized with ma_bs_doc_kq before exporting XML4. "
                "Pass allow_preliminary=true for preview/demo only.",
                status_code=409,
            )
        xml_bytes = request.app.state.xml_exporter.export_xml4(record)
        await request.app.state.store.add_audit_log(
            report_id=report_id,
            action="exported_xml130",
            actor=record.ma_bs_doc_kq.strip() or "system",
            detail=f"status={record.status}; allow_preliminary={allow_preliminary}",
        )
        headers["Content-Disposition"] = f'attachment; filename="XML4_{record.report_id}.xml"'
        return Response(
            content=xml_bytes,
            media_type="application/xml; charset=utf-8",
            headers=headers,
        )

    bundle = export_fhir_r4_bundle(record, request.app.state.mapper)
    await request.app.state.store.add_audit_log(
        report_id=report_id,
        action="exported_fhir_json",
        actor=record.ma_bs_doc_kq.strip() or "system",
        detail=f"status={record.status}; allow_preliminary={allow_preliminary}",
    )
    headers["Content-Disposition"] = f'attachment; filename="FHIR_{record.report_id}.json"'
    return Response(
        content=json.dumps(bundle, ensure_ascii=False, indent=2),
        media_type="application/fhir+json",
        headers=headers,
    )
