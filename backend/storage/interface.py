from typing import Protocol

from backend.core.schemas import MohReportRecord, ReportListResponse, ReviewRequest


class ReportStoreProtocol(Protocol):
    """Storage abstraction so SQLite can be swapped for PostgreSQL without router changes."""

    @property
    def is_ready(self) -> bool: ...

    async def init_db(self) -> None: ...

    async def create_report(self, record: MohReportRecord, save_heatmap: bool = True) -> None: ...

    async def get_report(self, report_id: str) -> MohReportRecord | None: ...

    async def list_reports(
        self,
        status: str | None = None,
        ma_lk: str | None = None,
        patient_id: str | None = None,
        limit: int = 20,
        offset: int = 0,
    ) -> ReportListResponse: ...

    async def review_report(
        self, report_id: str, review: ReviewRequest
    ) -> MohReportRecord | None: ...

    async def add_audit_log(
        self, report_id: str, action: str, actor: str, detail: str
    ) -> None: ...
