import asyncio
import json
import threading
import time
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

from fastapi import Request

from backend.concurrency import InferenceQueueGuard
from backend.core.config import Settings
from backend.core.errors import AppError, ErrorCode
from backend.core.logging import format_log_fields, get_logger
from backend.core.schemas import (
    ClassificationResult,
    DiagnoseResponse,
    ExportUrls,
    MohReportRecord,
    ReportContent,
)
from backend.pipeline.interface import BaseInferenceEngine
from backend.pipeline.report_parser import parse_radiology_report
from backend.standards.dicom_handler import ingest_medical_image
from backend.standards.fhir_exporter import export_fhir_r4_bundle
from backend.standards.icd10_mapper import Icd10Mapper
from backend.standards.vn_report_template import build_vietnamese_template_report
from backend.standards.xml130_exporter import Xml130Exporter
from backend.storage.database import ReportStore

logger = get_logger(__name__)


def _sse_event(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _make_ids() -> tuple[str, str]:
    suffix = uuid.uuid4().hex[:8]
    stamp = datetime.now(UTC).strftime("%y%m%d")
    return f"req_{suffix}", f"rpt_{stamp}_{suffix}"


def _now_ngay_kq() -> str:
    return datetime.now().strftime("%Y%m%d%H%M")


class DiagnosisService:
    """Orchestrates Stages 0 -> 3 across DICOM ingestion, AI engine, and MOH standards."""

    def __init__(
        self,
        settings: Settings,
        engine: BaseInferenceEngine,
        mapper: Icd10Mapper,
        xml_exporter: Xml130Exporter,
        store: ReportStore,
        queue_guard: InferenceQueueGuard,
    ) -> None:
        self.settings = settings
        self.engine = engine
        self.mapper = mapper
        self.xml_exporter = xml_exporter
        self.store = store
        self.queue_guard = queue_guard

    def _ensure_ready(self) -> None:
        health = self.engine.health()
        if not health.classifier_ready:
            raise AppError(
                ErrorCode.MODEL_NOT_READY,
                f"Classifier engine is not ready: {health.message}",
                status_code=503,
            )

    def _export_urls(self, report_id: str) -> ExportUrls:
        return ExportUrls(
            xml130=f"/api/v1/reports/{report_id}/export?format=xml130",
            fhir_json=f"/api/v1/reports/{report_id}/export?format=fhir_json",
        )

    def _build_record(
        self,
        request_id: str,
        report_id: str,
        ma_lk: str,
        ma_dich_vu: str | None,
        dicom_meta: Any,
        classification: ClassificationResult,
        report: ReportContent,
        icd10_codes: list[str],
        total_latency_ms: float,
    ) -> MohReportRecord:
        svc = self.mapper.resolve_service(ma_dich_vu)
        now_iso = datetime.now(UTC).isoformat()
        return MohReportRecord(
            report_id=report_id,
            request_id=request_id,
            ma_lk=ma_lk or report_id,
            ma_dich_vu=svc.ma_dich_vu,
            ma_chi_so=svc.ma_chi_so,
            ten_chi_so=svc.ten_chi_so,
            status="preliminary",
            dicom_metadata=dicom_meta,
            predictions=classification.predictions,
            heatmap_base64=classification.heatmap_base64,
            findings_en=report.findings_en,
            impression_en=report.impression_en,
            findings_vi=report.findings_vi,
            impression_vi=report.impression_vi,
            mo_ta_vi=report.mo_ta_vi,
            ket_luan_vi=report.ket_luan_vi,
            report_source=report.source,
            icd10_codes=icd10_codes,
            ma_bs_doc_kq="",
            ngay_kq=_now_ngay_kq(),
            model_bundle_version=self.engine.get_model_info().bundle_version,
            stage1_latency_ms=classification.latency_ms,
            total_latency_ms=round(total_latency_ms, 2),
            created_at=now_iso,
            updated_at=now_iso,
        )

    async def diagnose(
        self,
        filename: str,
        file_bytes: bytes,
        ma_lk: str | None = None,
        patient_id: str | None = None,
        ma_dich_vu: str | None = None,
        include_heatmap: bool = True,
        generate_report: bool = True,
        use_guided_prompt: bool = True,
        include_fhir: bool = False,
        request_id: str | None = None,
    ) -> DiagnoseResponse:
        self._ensure_ready()
        t_start = time.perf_counter()
        req_id, report_id = _make_ids()
        if request_id:
            req_id = request_id

        # Stage 0: Ingestion & DICOM normalization (runs before holding GPU lock)
        processed = ingest_medical_image(
            filename=filename,
            data=file_bytes,
            max_dicom_mb=self.settings.max_dicom_mb,
            max_image_mb=self.settings.max_image_mb,
            preview_max_size=self.settings.heatmap_max_size,
        )
        if patient_id:
            processed.dicom_metadata.patient_id = patient_id.strip()

        async with self.queue_guard.acquire():
            try:
                classification = await asyncio.wait_for(
                    asyncio.to_thread(
                        self.engine.predict_classification,
                        processed.normalized_png_bytes,
                        include_heatmap,
                    ),
                    timeout=self.settings.inference_timeout_s,
                )
            except TimeoutError as exc:
                raise AppError(
                    ErrorCode.INFERENCE_TIMEOUT,
                    "Classifier inference timed out.",
                    status_code=504,
                ) from exc

            # Enrich predictions with Vietnamese label + ICD-10
            enriched_preds = self.mapper.enrich_predictions(classification.predictions)
            classification = classification.model_copy(update={"predictions": enriched_preds})
            icd10_codes = self.mapper.extract_positive_icd10_codes(enriched_preds)

            # Stage 2: Report generation
            findings_en = ""
            impression_en = ""
            ttft_ms: float | None = None
            rep_latency_ms = 0.0
            rep_source = "template_fallback"

            if not generate_report:
                report = ReportContent(source="disabled", latency_ms=0.0)
            else:
                if self.settings.enable_vlm and self.engine.health().vlm_ready:
                    cancel_event = threading.Event()
                    hints = enriched_preds if use_guided_prompt else None

                    def _collect_vlm() -> tuple[str, str, float | None, float]:
                        t0 = time.perf_counter()
                        first_tok: float | None = None
                        f_parts: list[str] = []
                        i_parts: list[str] = []
                        for chunk in self.engine.stream_report(
                            processed.normalized_png_bytes,
                            classification_hints=hints,
                            cancel_event=cancel_event,
                        ):
                            if first_tok is None:
                                first_tok = round((time.perf_counter() - t0) * 1000.0, 2)
                            if chunk.section == "findings":
                                f_parts.append(chunk.token)
                            else:
                                i_parts.append(chunk.token)
                        return (
                            "".join(f_parts).strip(),
                            "".join(i_parts).strip(),
                            first_tok,
                            round((time.perf_counter() - t0) * 1000.0, 2),
                        )

                    try:
                        findings_en, impression_en, ttft_ms, rep_latency_ms = (
                            await asyncio.wait_for(
                                asyncio.to_thread(_collect_vlm),
                                timeout=self.settings.inference_timeout_s,
                            )
                        )
                        if findings_en and not impression_en:
                            findings_en, impression_en = parse_radiology_report(findings_en)
                        if findings_en or impression_en:
                            rep_source = "vlm"
                    except TimeoutError:
                        cancel_event.set()
                        logger.warning(
                            "VLM timed out; falling back to Vietnamese template (%s)",
                            format_log_fields(request_id=req_id),
                        )
                        rep_source = "template_fallback"

                report = build_vietnamese_template_report(
                    predictions=enriched_preds,
                    mapper=self.mapper,
                    view_position=processed.dicom_metadata.view_position,
                    findings_en=findings_en,
                    impression_en=impression_en,
                    source=rep_source,
                    ttft_ms=ttft_ms,
                    latency_ms=rep_latency_ms,
                )

        total_latency_ms = round((time.perf_counter() - t_start) * 1000.0, 2)

        # Stage 3: Persist lightweight MOH record (never persists raw X-ray bytes)
        record = self._build_record(
            request_id=req_id,
            report_id=report_id,
            ma_lk=(ma_lk or report_id).strip(),
            ma_dich_vu=ma_dich_vu,
            dicom_meta=processed.dicom_metadata,
            classification=classification,
            report=report,
            icd10_codes=icd10_codes,
            total_latency_ms=total_latency_ms,
        )
        await self.store.create_report(record, save_heatmap=True)

        fhir_bundle = export_fhir_r4_bundle(record, self.mapper) if include_fhir else None

        logger.info(
            "diagnose_complete %s",
            format_log_fields(
                request_id=req_id,
                report_id=report_id,
                is_dicom=processed.dicom_metadata.is_dicom,
                stage1_ms=classification.latency_ms,
                report_source=report.source,
                total_ms=total_latency_ms,
            ),
        )

        return DiagnoseResponse(
            request_id=req_id,
            report_id=report_id,
            status="preliminary",
            dicom_metadata=processed.dicom_metadata,
            classification=classification,
            report=report,
            icd10_codes=icd10_codes,
            export_urls=self._export_urls(report_id),
            fhir_bundle=fhir_bundle,
            total_latency_ms=total_latency_ms,
            model_bundle_version=record.model_bundle_version,
        )

    async def diagnose_stream(
        self,
        request: Request,
        filename: str,
        file_bytes: bytes,
        ma_lk: str | None = None,
        patient_id: str | None = None,
        ma_dich_vu: str | None = None,
        include_heatmap: bool = True,
        generate_report: bool = True,
        use_guided_prompt: bool = True,
        request_id: str | None = None,
    ) -> AsyncIterator[str]:
        """Yield Server-Sent Events: metadata -> classification -> report_token* -> report_complete.

        Triggers `cancel_event.set()` immediately if the client disconnects mid-stream.
        """
        t_start = time.perf_counter()
        req_id, report_id = _make_ids()
        if request_id:
            req_id = request_id

        try:
            self._ensure_ready()
            processed = ingest_medical_image(
                filename=filename,
                data=file_bytes,
                max_dicom_mb=self.settings.max_dicom_mb,
                max_image_mb=self.settings.max_image_mb,
                preview_max_size=self.settings.heatmap_max_size,
            )
            if patient_id:
                processed.dicom_metadata.patient_id = patient_id.strip()

            yield _sse_event(
                "metadata",
                {
                    "request_id": req_id,
                    "report_id": report_id,
                    "status": "preliminary",
                    "dicom_metadata": processed.dicom_metadata.model_dump(),
                },
            )

            async with self.queue_guard.acquire():
                classification = await asyncio.wait_for(
                    asyncio.to_thread(
                        self.engine.predict_classification,
                        processed.normalized_png_bytes,
                        include_heatmap,
                    ),
                    timeout=self.settings.inference_timeout_s,
                )
                enriched_preds = self.mapper.enrich_predictions(classification.predictions)
                classification = classification.model_copy(
                    update={"predictions": enriched_preds}
                )
                icd10_codes = self.mapper.extract_positive_icd10_codes(enriched_preds)

                yield _sse_event(
                    "classification",
                    {
                        "predictions": [p.model_dump() for p in enriched_preds],
                        "heatmap_base64": classification.heatmap_base64,
                        "icd10_codes": icd10_codes,
                        "latency_ms": classification.latency_ms,
                    },
                )

                findings_parts: list[str] = []
                impression_parts: list[str] = []
                ttft_ms: float | None = None
                rep_latency_ms = 0.0
                rep_source = "template_fallback"

                if (
                    generate_report
                    and self.settings.enable_vlm
                    and self.engine.health().vlm_ready
                ):
                    cancel_event = threading.Event()
                    loop = asyncio.get_running_loop()
                    token_queue: asyncio.Queue[object] = asyncio.Queue()
                    sentinel = object()
                    hints = enriched_preds if use_guided_prompt else None

                    def _producer() -> None:
                        try:
                            for chunk in self.engine.stream_report(
                                processed.normalized_png_bytes,
                                classification_hints=hints,
                                cancel_event=cancel_event,
                            ):
                                if cancel_event.is_set():
                                    break
                                loop.call_soon_threadsafe(token_queue.put_nowait, chunk)
                        except Exception as exc:
                            loop.call_soon_threadsafe(token_queue.put_nowait, exc)
                        finally:
                            loop.call_soon_threadsafe(token_queue.put_nowait, sentinel)

                    t_vlm = time.perf_counter()
                    producer_task = asyncio.create_task(asyncio.to_thread(_producer))
                    try:
                        while True:
                            if await request.is_disconnected():
                                cancel_event.set()
                                logger.info(
                                    "SSE client disconnected; cancelled VLM (%s)",
                                    format_log_fields(request_id=req_id),
                                )
                                return

                            try:
                                item = await asyncio.wait_for(
                                    token_queue.get(),
                                    timeout=self.settings.inference_timeout_s,
                                )
                            except TimeoutError:
                                cancel_event.set()
                                rep_source = "template_fallback"
                                yield _sse_event(
                                    "error",
                                    {
                                        "code": ErrorCode.INFERENCE_TIMEOUT.value,
                                        "message": "VLM timed out; switched to template fallback.",
                                    },
                                )
                                break

                            if item is sentinel:
                                break
                            if isinstance(item, Exception):
                                cancel_event.set()
                                rep_source = "template_fallback"
                                break

                            if ttft_ms is None:
                                ttft_ms = round((time.perf_counter() - t_vlm) * 1000.0, 2)
                            if item.section == "findings":  # type: ignore[attr-defined]
                                findings_parts.append(item.token)  # type: ignore[attr-defined]
                            else:
                                impression_parts.append(item.token)  # type: ignore[attr-defined]

                            yield _sse_event(
                                "report_token",
                                {
                                    "token": item.token,  # type: ignore[attr-defined]
                                    "section": item.section,  # type: ignore[attr-defined]
                                },
                            )
                        rep_latency_ms = round((time.perf_counter() - t_vlm) * 1000.0, 2)
                        if findings_parts or impression_parts:
                            rep_source = "vlm"
                    finally:
                        cancel_event.set()
                        await producer_task

                if not generate_report:
                    report = ReportContent(source="disabled", latency_ms=0.0)
                else:
                    findings_en = "".join(findings_parts).strip()
                    impression_en = "".join(impression_parts).strip()
                    if findings_en and not impression_en:
                        findings_en, impression_en = parse_radiology_report(findings_en)
                    report = build_vietnamese_template_report(
                        predictions=enriched_preds,
                        mapper=self.mapper,
                        view_position=processed.dicom_metadata.view_position,
                        findings_en=findings_en,
                        impression_en=impression_en,
                        source=rep_source,
                        ttft_ms=ttft_ms,
                        latency_ms=rep_latency_ms,
                    )

            total_latency_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            record = self._build_record(
                request_id=req_id,
                report_id=report_id,
                ma_lk=(ma_lk or report_id).strip(),
                ma_dich_vu=ma_dich_vu,
                dicom_meta=processed.dicom_metadata,
                classification=classification,
                report=report,
                icd10_codes=icd10_codes,
                total_latency_ms=total_latency_ms,
            )
            await self.store.create_report(record, save_heatmap=True)

            yield _sse_event(
                "report_complete",
                {
                    "request_id": req_id,
                    "report_id": report_id,
                    "status": "preliminary",
                    "report": report.model_dump(),
                    "icd10_codes": icd10_codes,
                    "export_urls": self._export_urls(report_id).model_dump(),
                    "total_latency_ms": total_latency_ms,
                    "model_bundle_version": record.model_bundle_version,
                },
            )
        except AppError as exc:
            yield _sse_event(
                "error",
                {"code": exc.code.value, "message": exc.message},
            )
        except TimeoutError:
            yield _sse_event(
                "error",
                {
                    "code": ErrorCode.INFERENCE_TIMEOUT.value,
                    "message": "Inference timed out.",
                },
            )
        except Exception as exc:
            logger.exception("SSE stream failed: %s", exc)
            yield _sse_event(
                "error",
                {
                    "code": ErrorCode.INTERNAL_ERROR.value,
                    "message": "An unexpected error occurred during streaming diagnosis.",
                },
            )
