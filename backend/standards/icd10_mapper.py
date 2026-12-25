from pathlib import Path

import yaml

from backend.core.schemas import (
    CatalogEntry,
    DiseasePrediction,
    MohCatalogResponse,
    MohServiceInfo,
)


class Icd10Mapper:
    """Maps English AI labels (CheXpert / IU X-Ray) to Vietnamese MOH ICD-10 & DVKT codes."""

    def __init__(self, catalog_path: Path) -> None:
        self._catalog_path = catalog_path
        self.default_service: MohServiceInfo
        self.services: list[MohServiceInfo] = []
        self.entries: list[CatalogEntry] = []
        self._by_label: dict[str, CatalogEntry] = {}
        self._by_icd10: dict[str, CatalogEntry] = {}
        self.reload()

    def reload(self) -> None:
        with self._catalog_path.open("r", encoding="utf-8") as fh:
            raw = yaml.safe_load(fh)

        self.default_service = MohServiceInfo(**raw["default_service"])
        self.services = [MohServiceInfo(**s) for s in raw.get("services", [])] or [
            self.default_service
        ]
        self.entries = [CatalogEntry(**p) for p in raw.get("pathologies", [])]
        self._by_label = {e.ai_label.lower(): e for e in self.entries}
        self._by_icd10 = {}
        for entry in self.entries:
            code = entry.icd10_code.strip().upper()
            if code:
                self._by_icd10.setdefault(code, entry)

    def lookup_label(self, ai_label: str) -> CatalogEntry | None:
        return self._by_label.get(ai_label.strip().lower())

    def lookup_icd10(self, icd10_code: str) -> CatalogEntry | None:
        return self._by_icd10.get(icd10_code.strip().upper())

    def resolve_service(self, ma_dich_vu: str | None = None) -> MohServiceInfo:
        if ma_dich_vu:
            for svc in self.services:
                if svc.ma_dich_vu == ma_dich_vu.strip():
                    return svc
            return MohServiceInfo(
                ma_dich_vu=ma_dich_vu.strip(),
                ma_chi_so=self.default_service.ma_chi_so,
                ten_chi_so=self.default_service.ten_chi_so,
                loinc_code=self.default_service.loinc_code,
                loinc_display=self.default_service.loinc_display,
            )
        return self.default_service

    def enrich_predictions(
        self, predictions: list[DiseasePrediction]
    ) -> list[DiseasePrediction]:
        enriched: list[DiseasePrediction] = []
        for pred in predictions:
            entry = self.lookup_label(pred.label)
            enriched.append(
                pred.model_copy(
                    update={
                        "label_vi": entry.label_vi if entry else pred.label,
                        "icd10_code": entry.icd10_code if entry else "",
                    }
                )
            )
        return enriched

    def extract_positive_icd10_codes(
        self, predictions: list[DiseasePrediction]
    ) -> list[str]:
        positives = [p for p in predictions if p.positive and p.label != "No Finding"]
        no_finding_pred = next((p for p in predictions if p.label == "No Finding"), None)
        no_finding = self.lookup_label("No Finding")
        default_nf = (
            [no_finding.icd10_code] if (no_finding and no_finding.icd10_code) else ["Z00.0"]
        )

        if not positives:
            return default_nf

        codes: list[str] = []
        for pred in positives:
            code = pred.icd10_code
            if not code:
                entry = self.lookup_label(pred.label)
                code = entry.icd10_code if entry else ""
            if code and code not in codes:
                codes.append(code)

        if not codes and no_finding_pred is not None and no_finding_pred.positive:
            return default_nf
        return codes

    def get_catalog_response(self) -> MohCatalogResponse:
        return MohCatalogResponse(
            default_service=self.default_service,
            services=self.services,
            pathologies=self.entries,
        )
