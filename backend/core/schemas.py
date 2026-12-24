from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

ReportStatus = Literal["preliminary", "final", "amended"]
ReportSource = Literal["vlm", "template_fallback", "disabled"]
ReportSection = Literal["findings", "impression"]


class EngineHealth(BaseModel):
    classifier_ready: bool
    vlm_ready: bool
    device: str = "cpu"
    message: str = "ok"


class ClassifierMetadata(BaseModel):
    architecture: str
    runtime: str
    input_size: list[int]
    labels: list[str]
    thresholds: dict[str, float]


class VlmMetadata(BaseModel):
    enabled: bool
    model_name: str | None = None
    runtime: str | None = None
    max_new_tokens: int = 256


class ModelMetadata(BaseModel):
    bundle_version: str
    classifier: ClassifierMetadata
    vlm: VlmMetadata


class DiseasePrediction(BaseModel):
    label: str
    label_vi: str = ""
    icd10_code: str = ""
    probability: float = Field(ge=0.0, le=1.0)
    threshold: float = Field(ge=0.0, le=1.0)
    positive: bool


class ClassificationResult(BaseModel):
    predictions: list[DiseasePrediction]
    heatmap_base64: str | None = None
    latency_ms: float


class ReportStreamChunk(BaseModel):
    token: str
    section: ReportSection
    is_final: bool = False


class DicomMetadata(BaseModel):
    is_dicom: bool = False
    patient_id: str | None = None
    study_instance_uid: str | None = None
    series_instance_uid: str | None = None
    sop_instance_uid: str | None = None
    modality: str | None = None
    view_position: str | None = None
    photometric_interpretation: str | None = None
    study_date: str | None = None
    institution_name: str | None = None
    original_width: int | None = None
    original_height: int | None = None
    preview_image_base64: str | None = None


class ReportContent(BaseModel):
    findings_en: str = ""
    impression_en: str = ""
    findings_vi: str = ""
    impression_vi: str = ""
    mo_ta_vi: str = ""
    ket_luan_vi: str = ""
    raw_text: str = ""
    source: ReportSource = "template_fallback"
    ttft_ms: float | None = None
    latency_ms: float = 0.0


class ExportUrls(BaseModel):
    xml130: str
    fhir_json: str


class DiagnoseResponse(BaseModel):
    request_id: str
    report_id: str
    status: ReportStatus = "preliminary"
    dicom_metadata: DicomMetadata
    classification: ClassificationResult
    report: ReportContent
    icd10_codes: list[str] = Field(default_factory=list)
    export_urls: ExportUrls
    fhir_bundle: dict[str, Any] | None = None
    total_latency_ms: float
    model_bundle_version: str


class AuditLogEntry(BaseModel):
    id: int
    report_id: str
    action: str
    actor: str
    detail: str
    created_at: str


class MohReportRecord(BaseModel):
    report_id: str
    request_id: str
    ma_lk: str
    ma_dich_vu: str
    ma_chi_so: str
    ten_chi_so: str
    status: ReportStatus = "preliminary"
    dicom_metadata: DicomMetadata
    predictions: list[DiseasePrediction]
    heatmap_base64: str | None = None
    findings_en: str = ""
    impression_en: str = ""
    findings_vi: str = ""
    impression_vi: str = ""
    mo_ta_vi: str = ""
    ket_luan_vi: str = ""
    report_source: ReportSource = "template_fallback"
    icd10_codes: list[str] = Field(default_factory=list)
    ma_bs_doc_kq: str = ""
    ngay_kq: str
    model_bundle_version: str
    stage1_latency_ms: float = 0.0
    total_latency_ms: float = 0.0
    created_at: str
    updated_at: str
    reviewed_at: str | None = None
    audit_logs: list[AuditLogEntry] = Field(default_factory=list)


class ReportListResponse(BaseModel):
    items: list[MohReportRecord]
    total: int
    limit: int
    offset: int


class ReviewRequest(BaseModel):
    mo_ta_vi: str = Field(min_length=1)
    ket_luan_vi: str = Field(min_length=1)
    icd10_codes: list[str] = Field(default_factory=list)
    ma_bs_doc_kq: str = ""
    status: Literal["final", "amended"] = "final"

    @model_validator(mode="after")
    def validate_physician_code_when_finalized(self) -> "ReviewRequest":
        if self.status in ("final", "amended") and not self.ma_bs_doc_kq.strip():
            raise ValueError(
                "ma_bs_doc_kq is required when finalizing or amending a report."
            )
        return self


class MohServiceInfo(BaseModel):
    ma_dich_vu: str
    ma_chi_so: str
    ten_chi_so: str
    loinc_code: str
    loinc_display: str


class CatalogEntry(BaseModel):
    ai_label: str
    label_vi: str
    icd10_code: str
    icd10_name_vi: str
    finding_template_vi: str = ""
    impression_template_vi: str = ""


class MohCatalogResponse(BaseModel):
    default_service: MohServiceInfo
    services: list[MohServiceInfo]
    pathologies: list[CatalogEntry]


class HealthResponse(BaseModel):
    status: Literal["alive"] = "alive"
    uptime_s: float
    version: str


class ReadyResponse(BaseModel):
    status: Literal["ready", "not_ready"]
    classifier_ready: bool
    vlm_enabled: bool
    vlm_ready: bool
    db_ready: bool
    queue_depth: int
    device: str
    ram_used_mb: float
    engine_mode: str
