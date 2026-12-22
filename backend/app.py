import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from backend.concurrency import InferenceQueueGuard
from backend.core.config import Settings
from backend.core.errors import register_exception_handlers
from backend.core.logging import configure_logging, get_logger
from backend.pipeline.factory import create_inference_engine
from backend.routers import diagnose, health, models, reports
from backend.service import DiagnosisService
from backend.standards.icd10_mapper import Icd10Mapper
from backend.standards.xml130_exporter import Xml130Exporter
from backend.storage.database import ReportStore

logger = get_logger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings()
    configure_logging(cfg.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.started_at = time.monotonic()
        app.state.settings = cfg

        mapper = Icd10Mapper(cfg.catalog_path)
        xml_exporter = Xml130Exporter(cfg.xsd_path)
        store = ReportStore(cfg.db_path)
        await store.init_db()

        engine = create_inference_engine(cfg)
        engine.load()

        queue_guard = InferenceQueueGuard(max_queue_size=cfg.max_queue_size)
        diagnosis_service = DiagnosisService(
            settings=cfg,
            engine=engine,
            mapper=mapper,
            xml_exporter=xml_exporter,
            store=store,
            queue_guard=queue_guard,
        )

        app.state.mapper = mapper
        app.state.xml_exporter = xml_exporter
        app.state.store = store
        app.state.engine = engine
        app.state.queue_guard = queue_guard
        app.state.diagnosis_service = diagnosis_service

        logger.info(
            "Startup complete | engine_mode=%s enable_vlm=%s save_artifacts=%s",
            cfg.engine_mode,
            cfg.enable_vlm,
            cfg.save_inference_artifacts,
        )
        yield
        logger.info("Shutting down %s", cfg.app_name)

    app = FastAPI(
        title=cfg.app_name,
        version=cfg.app_version,
        description=(
            "End-to-End Chest X-Ray Diagnosis, Grad-CAM XAI, and Vietnamese Ministry of Health "
            "Standardization (DICOM, ICD-10, XML4 QĐ 130/QĐ-BYT, HL7 FHIR R4)."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID", "X-Report-Status", "Retry-After", "Content-Disposition"],
    )

    @app.middleware("http")
    async def attach_request_id(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or f"req_{uuid.uuid4().hex[:8]}"
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    register_exception_handlers(app)
    app.include_router(health.router)
    app.include_router(models.router)
    app.include_router(diagnose.router)
    app.include_router(reports.router)

    return app
