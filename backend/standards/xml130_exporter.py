from pathlib import Path

from lxml import etree

from backend.core.errors import AppError, ErrorCode
from backend.core.schemas import MohReportRecord


class Xml130Exporter:
    """Exports and validates XML Table 4 (`XML4`) per Vietnamese MOH Decision 130/QĐ-BYT."""

    def __init__(self, xsd_path: Path) -> None:
        self._xsd_path = xsd_path
        schema_doc = etree.parse(str(xsd_path))
        self._schema = etree.XMLSchema(schema_doc)

    def export_xml4(self, record: MohReportRecord, stt: int = 1) -> bytes:
        root = etree.Element("DS_CHI_TIET_CLS")
        item = etree.SubElement(root, "CHI_TIET_CLS")

        def add_text(tag: str, value: str, use_cdata: bool = False) -> None:
            el = etree.SubElement(item, tag)
            if use_cdata:
                el.text = etree.CDATA(value)
            else:
                el.text = value

        add_text("MA_LK", record.ma_lk)
        add_text("STT", str(stt))
        add_text("MA_DICH_VU", record.ma_dich_vu)
        add_text("MA_CHI_SO", record.ma_chi_so)
        add_text("TEN_CHI_SO", record.ten_chi_so)
        add_text("GIA_TRI", "")
        add_text("DON_VI_DO", "")
        add_text("MO_TA", record.mo_ta_vi, use_cdata=True)
        add_text("KET_LUAN", record.ket_luan_vi, use_cdata=True)
        add_text("NGAY_KQ", record.ngay_kq)
        add_text("MA_BS_DOC_KQ", record.ma_bs_doc_kq)
        add_text("DU_PHONG", ",".join(record.icd10_codes))

        if not self._schema.validate(root):
            errors = "; ".join(str(e.message) for e in self._schema.error_log)
            raise AppError(
                ErrorCode.SCHEMA_VALIDATION_FAILED,
                f"XML4 validation failed against {self._xsd_path.name}: {errors}",
                status_code=500,
            )

        return etree.tostring(
            root,
            pretty_print=True,
            xml_declaration=True,
            encoding="UTF-8",
        )
