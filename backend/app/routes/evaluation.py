from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.dependencies import get_evaluation_service
from app.schemas import (
    EvaluationCompareRequest,
    EvaluationListResponse,
    EvaluationResult,
)
from app.services.evaluation import EvaluationService

router = APIRouter(prefix="/api/evaluation", tags=["evaluation"])


@router.post("/compare", response_model=EvaluationResult, status_code=201)
async def compare_evaluation(
    payload: EvaluationCompareRequest,
    service: EvaluationService = Depends(get_evaluation_service),
) -> EvaluationResult:
    return await service.compare(payload)


@router.get("/results", response_model=EvaluationListResponse)
async def list_evaluation_results(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    service: EvaluationService = Depends(get_evaluation_service),
) -> EvaluationListResponse:
    return service.list_results(limit=limit, offset=offset)
