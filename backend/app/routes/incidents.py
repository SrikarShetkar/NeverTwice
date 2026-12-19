from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.agents.incident_agent import IncidentAgent
from app.dependencies import get_agent
from app.schemas import (
    AnalysisRequest,
    AnalysisResponse,
    FeedbackCreate,
    FeedbackResponse,
    IncidentCreate,
    IncidentDetail,
    IncidentListResponse,
    IncidentRecord,
    RiskCheckRequest,
    RiskCheckResponse,
)

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


@router.get("", response_model=IncidentListResponse)
async def list_incidents(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    agent: IncidentAgent = Depends(get_agent),
) -> IncidentListResponse:
    return agent.list_incidents(limit=limit, offset=offset)


@router.post("", response_model=IncidentRecord, status_code=201)
async def create_incident(
    payload: IncidentCreate,
    agent: IncidentAgent = Depends(get_agent),
) -> IncidentRecord:
    return agent.create_incident(payload)


@router.get("/{incident_id}", response_model=IncidentDetail)
async def get_incident(
    incident_id: str,
    agent: IncidentAgent = Depends(get_agent),
) -> IncidentDetail:
    return agent.get_incident_detail(incident_id)


@router.post("/{incident_id}/analyze", response_model=AnalysisResponse)
async def analyze_incident(
    incident_id: str,
    payload: AnalysisRequest | None = None,
    agent: IncidentAgent = Depends(get_agent),
) -> AnalysisResponse:
    return await agent.analyze_incident(incident_id, payload or AnalysisRequest())


@router.post("/{incident_id}/feedback", response_model=FeedbackResponse, status_code=201)
async def record_feedback(
    incident_id: str,
    payload: FeedbackCreate,
    agent: IncidentAgent = Depends(get_agent),
) -> FeedbackResponse:
    return await agent.record_feedback(incident_id, payload)


@router.post("/{incident_id}/risk-check", response_model=RiskCheckResponse)
async def risk_check(
    incident_id: str,
    payload: RiskCheckRequest | None = None,
    agent: IncidentAgent = Depends(get_agent),
) -> RiskCheckResponse:
    return await agent.risk_check(incident_id, payload or RiskCheckRequest())
