import json
from datetime import UTC, datetime
from pathlib import Path

import aiosqlite

from backend.core.schemas import (
    AuditLogEntry,
    DicomMetadata,
    DiseasePrediction,
    MohReportRecord,
    ReportListResponse,
    ReviewRequest,
)
from backend.standards.vn_translator import translate_cxr_to_vietnamese


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


class ReportStore:
    """Lightweight SQLite store (`aiosqlite`) for reports and physician sign-off audit logs.

    Raw X-ray images are NEVER persisted here (only structured metadata, report text,
    predictions, ICD-10 codes, and optional small heatmap overlay for UI review).
    """

    def __init__(self, db_path: Path) -> None:
        self._db_path = db_path
        self._ready = False

    @property
    def is_ready(self) -> bool:
        return self._ready

    async def init_db(self) -> None:
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        async with aiosqlite.connect(self._db_path) as conn:
            await conn.execute("PRAGMA journal_mode=WAL")
            await conn.execute("PRAGMA synchronous=NORMAL")
            await conn.execute("PRAGMA foreign_keys=ON")
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS reports (
                    report_id TEXT PRIMARY KEY,
                    request_id TEXT NOT NULL,
                    ma_lk TEXT NOT NULL,
                    patient_id TEXT NOT NULL DEFAULT '',
                    ma_dich_vu TEXT NOT NULL,
                    ma_chi_so TEXT NOT NULL,
                    ten_chi_so TEXT NOT NULL,
                    status TEXT NOT NULL,
                    dicom_metadata_json TEXT NOT NULL,
                    predictions_json TEXT NOT NULL,
                    heatmap_base64 TEXT,
                    findings_en TEXT NOT NULL DEFAULT '',
                    impression_en TEXT NOT NULL DEFAULT '',
                    mo_ta_vi TEXT NOT NULL DEFAULT '',
                    ket_luan_vi TEXT NOT NULL DEFAULT '',
                    report_source TEXT NOT NULL,
                    icd10_codes_json TEXT NOT NULL,
                    ma_bs_doc_kq TEXT NOT NULL DEFAULT '',
                    ngay_kq TEXT NOT NULL,
                    model_bundle_version TEXT NOT NULL,
                    stage1_latency_ms REAL NOT NULL DEFAULT 0,
                    total_latency_ms REAL NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    reviewed_at TEXT
                )
                """
            )
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id TEXT NOT NULL,
                    action TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    detail TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(report_id) REFERENCES reports(report_id)
                )
                """
            )
            # Safe schema migration for existing SQLite files created before patient_id column.
            col_cur = await conn.execute("PRAGMA table_info(reports)")
            cols = {row[1] for row in await col_cur.fetchall()}
            if "patient_id" not in cols:
                await conn.execute(
                    "ALTER TABLE reports ADD COLUMN patient_id TEXT NOT NULL DEFAULT ''"
                )
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_reports_ma_lk ON reports(ma_lk)"
            )
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_reports_patient_id ON reports(patient_id)"
            )
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status)"
            )
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at DESC)"
            )
            await conn.commit()
        self._ready = True

    def _row_to_record(
        self, row: aiosqlite.Row, audit_logs: list[AuditLogEntry] | None = None
    ) -> MohReportRecord:
        return MohReportRecord(
            report_id=row["report_id"],
            request_id=row["request_id"],
            ma_lk=row["ma_lk"],
            ma_dich_vu=row["ma_dich_vu"],
            ma_chi_so=row["ma_chi_so"],
            ten_chi_so=row["ten_chi_so"],
            status=row["status"],
            dicom_metadata=DicomMetadata.model_validate_json(row["dicom_metadata_json"]),
            predictions=[
                DiseasePrediction.model_validate(item)
                for item in json.loads(row["predictions_json"])
            ],
            heatmap_base64=row["heatmap_base64"],
            findings_en=row["findings_en"],
            impression_en=row["impression_en"],
            findings_vi=translate_cxr_to_vietnamese(row["findings_en"]),
            impression_vi=translate_cxr_to_vietnamese(row["impression_en"]),
            mo_ta_vi=row["mo_ta_vi"],
            ket_luan_vi=row["ket_luan_vi"],
            report_source=row["report_source"],
            icd10_codes=json.loads(row["icd10_codes_json"]),
            ma_bs_doc_kq=row["ma_bs_doc_kq"],
            ngay_kq=row["ngay_kq"],
            model_bundle_version=row["model_bundle_version"],
            stage1_latency_ms=row["stage1_latency_ms"],
            total_latency_ms=row["total_latency_ms"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            reviewed_at=row["reviewed_at"],
            audit_logs=audit_logs or [],
        )

    async def create_report(self, record: MohReportRecord, save_heatmap: bool = True) -> None:
        async with aiosqlite.connect(self._db_path) as conn:
            await conn.execute(
                """
                INSERT INTO reports (
                    report_id, request_id, ma_lk, patient_id, ma_dich_vu, ma_chi_so, ten_chi_so,
                    status, dicom_metadata_json, predictions_json, heatmap_base64,
                    findings_en, impression_en, mo_ta_vi, ket_luan_vi, report_source,
                    icd10_codes_json, ma_bs_doc_kq, ngay_kq, model_bundle_version,
                    stage1_latency_ms, total_latency_ms, created_at, updated_at, reviewed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.report_id,
                    record.request_id,
                    record.ma_lk,
                    record.dicom_metadata.patient_id or "",
                    record.ma_dich_vu,
                    record.ma_chi_so,
                    record.ten_chi_so,
                    record.status,
                    record.dicom_metadata.model_dump_json(),
                    json.dumps([p.model_dump() for p in record.predictions], ensure_ascii=False),
                    record.heatmap_base64 if save_heatmap else None,
                    record.findings_en,
                    record.impression_en,
                    record.mo_ta_vi,
                    record.ket_luan_vi,
                    record.report_source,
                    json.dumps(record.icd10_codes, ensure_ascii=False),
                    record.ma_bs_doc_kq,
                    record.ngay_kq,
                    record.model_bundle_version,
                    record.stage1_latency_ms,
                    record.total_latency_ms,
                    record.created_at,
                    record.updated_at,
                    record.reviewed_at,
                ),
            )
            await conn.execute(
                """
                INSERT INTO audit_logs (report_id, action, actor, detail, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    record.report_id,
                    "ai_generated",
                    "system",
                    f"source={record.report_source}; status={record.status}",
                    record.created_at,
                ),
            )
            await conn.commit()

    async def get_report(self, report_id: str) -> MohReportRecord | None:
        async with aiosqlite.connect(self._db_path) as conn:
            conn.row_factory = aiosqlite.Row
            cur = await conn.execute("SELECT * FROM reports WHERE report_id = ?", (report_id,))
            row = await cur.fetchone()
            if row is None:
                return None

            audit_cur = await conn.execute(
                "SELECT * FROM audit_logs WHERE report_id = ? ORDER BY id ASC",
                (report_id,),
            )
            audit_rows = await audit_cur.fetchall()
            audits = [
                AuditLogEntry(
                    id=a["id"],
                    report_id=a["report_id"],
                    action=a["action"],
                    actor=a["actor"],
                    detail=a["detail"],
                    created_at=a["created_at"],
                )
                for a in audit_rows
            ]
            return self._row_to_record(row, audit_logs=audits)

    async def list_reports(
        self,
        status: str | None = None,
        ma_lk: str | None = None,
        patient_id: str | None = None,
        limit: int = 20,
        offset: int = 0,
    ) -> ReportListResponse:
        clauses: list[str] = []
        params: list[object] = []
        if status:
            clauses.append("status = ?")
            params.append(status)
        if ma_lk:
            clauses.append("ma_lk LIKE ?")
            params.append(f"%{ma_lk}%")
        if patient_id:
            clauses.append("patient_id LIKE ?")
            params.append(f"%{patient_id}%")

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

        async with aiosqlite.connect(self._db_path) as conn:
            conn.row_factory = aiosqlite.Row
            count_cur = await conn.execute(
                f"SELECT COUNT(*) AS cnt FROM reports {where_sql}",
                params,
            )
            total = int((await count_cur.fetchone())["cnt"])

            list_cur = await conn.execute(
                f"SELECT * FROM reports {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
                [*params, limit, offset],
            )
            rows = await list_cur.fetchall()
            items = [self._row_to_record(r) for r in rows]

        return ReportListResponse(items=items, total=total, limit=limit, offset=offset)

    async def review_report(
        self, report_id: str, review: ReviewRequest
    ) -> MohReportRecord | None:
        now = _utc_now_iso()
        async with aiosqlite.connect(self._db_path) as conn:
            cur = await conn.execute(
                "SELECT status FROM reports WHERE report_id = ?",
                (report_id,),
            )
            row = await cur.fetchone()
            if row is None:
                return None

            await conn.execute(
                """
                UPDATE reports
                SET mo_ta_vi = ?, ket_luan_vi = ?, icd10_codes_json = ?,
                    ma_bs_doc_kq = ?, status = ?, updated_at = ?, reviewed_at = ?
                WHERE report_id = ?
                """,
                (
                    review.mo_ta_vi.strip(),
                    review.ket_luan_vi.strip(),
                    json.dumps(review.icd10_codes, ensure_ascii=False),
                    review.ma_bs_doc_kq.strip(),
                    review.status,
                    now,
                    now,
                    report_id,
                ),
            )
            await conn.execute(
                """
                INSERT INTO audit_logs (report_id, action, actor, detail, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    report_id,
                    f"doctor_review_{review.status}",
                    review.ma_bs_doc_kq.strip() or "unknown_physician",
                    f"icd10={','.join(review.icd10_codes)}",
                    now,
                ),
            )
            await conn.commit()

        return await self.get_report(report_id)

    async def add_audit_log(
        self, report_id: str, action: str, actor: str, detail: str
    ) -> None:
        now = _utc_now_iso()
        async with aiosqlite.connect(self._db_path) as conn:
            await conn.execute(
                """
                INSERT INTO audit_logs (report_id, action, actor, detail, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (report_id, action, actor, detail, now),
            )
            await conn.commit()
