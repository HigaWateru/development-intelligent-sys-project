from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables / `.env`."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CXR-MOH Diagnostic Platform"
    app_version: str = "0.1.0"
    log_level: str = "INFO"

    # AI Engine configuration
    engine_mode: Literal["mock", "real"] = "mock"
    model_bundle_dir: str = "./artifacts/serving"
    enable_vlm: bool = False
    verify_bundle_checksums: bool = False
    warmup_on_startup: bool = True

    # Optional OpenAI-compatible VLM server (MLC-LLM / llama-server / vLLM / Ollama)
    vlm_api_url: str | None = None
    vlm_api_key: str = "EMPTY"
    vlm_model_name: str | None = None

    # Privacy & storage
    save_inference_artifacts: bool = False
    sqlite_db_path: str = "./data/reports.db"

    # MOH standards configs
    moh_catalog_path: str = "./configs/moh_catalog.yaml"
    xml4_xsd_path: str = "./configs/schemas/xml4_130_byt.xsd"

    # Serving & concurrency guards
    max_queue_size: int = 3
    inference_timeout_s: float = 60.0
    heatmap_max_size: int = 512
    max_dicom_mb: int = 25
    max_image_mb: int = 15

    # CORS
    cors_origins: str = "http://localhost:5173,http://localhost:3000"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def bundle_path(self) -> Path:
        return Path(self.model_bundle_dir).resolve()

    @property
    def db_path(self) -> Path:
        return Path(self.sqlite_db_path).resolve()

    @property
    def catalog_path(self) -> Path:
        return Path(self.moh_catalog_path).resolve()

    @property
    def xsd_path(self) -> Path:
        return Path(self.xml4_xsd_path).resolve()
