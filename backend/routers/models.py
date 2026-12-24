from fastapi import APIRouter, Request

from backend.core.schemas import ModelMetadata, MohCatalogResponse

router = APIRouter(prefix="/api/v1", tags=["Models & Catalog"])


@router.get("/models", response_model=ModelMetadata)
async def get_models(request: Request) -> ModelMetadata:
    return request.app.state.engine.get_model_info()


@router.get("/catalog/icd10", response_model=MohCatalogResponse)
async def get_icd10_catalog(request: Request) -> MohCatalogResponse:
    return request.app.state.mapper.get_catalog_response()
