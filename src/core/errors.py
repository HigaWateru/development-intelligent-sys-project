from enum import StrEnum

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ErrorCode(StrEnum):
    INVALID_IMAGE_FORMAT = "INVALID_IMAGE_FORMAT"
    INVALID_DICOM_FILE = "INVALID_DICOM_FILE"
    IMAGE_TOO_LARGE = "IMAGE_TOO_LARGE"
    QUEUE_FULL = "QUEUE_FULL"
    MODEL_NOT_READY = "MODEL_NOT_READY"
    INFERENCE_TIMEOUT = "INFERENCE_TIMEOUT"
    REPORT_NOT_FOUND = "REPORT_NOT_FOUND"
    REPORT_NOT_FINALIZED = "REPORT_NOT_FINALIZED"
    SCHEMA_VALIDATION_FAILED = "SCHEMA_VALIDATION_FAILED"
    INTERNAL_ERROR = "INTERNAL_ERROR"


class AppError(Exception):
    """Structured domain error mapped to the standard JSON error envelope."""

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        status_code: int = 400,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.headers = headers or {}


def error_envelope(code: str, message: str, request_id: str) -> dict:
    return {
        "error": {
            "code": code,
            "message": message,
            "request_id": request_id,
        }
    }


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        request_id = getattr(request.state, "request_id", "req_unknown")
        return JSONResponse(
            status_code=exc.status_code,
            content=error_envelope(exc.code.value, exc.message, request_id),
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        request_id = getattr(request.state, "request_id", "req_unknown")
        first_msg = exc.errors()[0].get("msg", "Invalid request payload.") if exc.errors() else ""
        return JSONResponse(
            status_code=422,
            content=error_envelope(
                ErrorCode.INVALID_IMAGE_FORMAT.value,
                f"Validation error: {first_msg}",
                request_id,
            ),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        request_id = getattr(request.state, "request_id", "req_unknown")
        return JSONResponse(
            status_code=500,
            content=error_envelope(
                ErrorCode.INTERNAL_ERROR.value,
                "An unexpected internal error occurred.",
                request_id,
            ),
        )
