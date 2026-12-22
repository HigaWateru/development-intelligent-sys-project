import { apiUrl, parseApiError } from "../lib/apiClient";
import type { MohCatalogResponse } from "../types";

export async function fetchIcd10Catalog(): Promise<MohCatalogResponse> {
  const res = await fetch(apiUrl("/api/v1/catalog/icd10"));
  if (!res.ok) throw await parseApiError(res);
  return (await res.json()) as MohCatalogResponse;
}
