export interface MohServiceInfo {
  ma_dich_vu: string;
  ma_chi_so: string;
  ten_chi_so: string;
  loinc_code: string;
  loinc_display: string;
}

export interface CatalogEntry {
  ai_label: string;
  label_vi: string;
  icd10_code: string;
  icd10_name_vi: string;
  finding_template_vi: string;
  impression_template_vi: string;
}

export interface MohCatalogResponse {
  default_service: MohServiceInfo;
  services: MohServiceInfo[];
  pathologies: CatalogEntry[];
}
