from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Severity(str, Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class RiskLevel(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


_RISK_ORDER = {
    RiskLevel.LOW: 0,
    RiskLevel.MEDIUM: 1,
    RiskLevel.HIGH: 2,
    RiskLevel.CRITICAL: 3,
}


def max_risk(a: RiskLevel, b: RiskLevel) -> RiskLevel:
    return a if _RISK_ORDER[a] >= _RISK_ORDER[b] else b


class EvidenceSource(str, Enum):
    historical_evidence = "historical_evidence"
    current_observation = "current_observation"
    ai_inference = "ai_inference"


class FeedbackStatus(str, Enum):
    successful = "successful"
    failed = "failed"
    partially_successful = "partially_successful"
    not_attempted = "not_attempted"


class RiskCategory(str, Enum):
    repeated_failed_remediation = "repeated_failed_remediation"
    conflicting_outcomes = "conflicting_outcomes"
    infrastructure_mismatch = "infrastructure_mismatch"
    version_mismatch = "version_mismatch"
    observed_side_effect = "observed_side_effect"
    missing_prerequisite = "missing_prerequisite"
    insufficient_evidence = "insufficient_evidence"


def _coerce_str_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [line.strip() for line in value.splitlines() if line.strip()]
    if isinstance(value, (list, tuple, set)):
        return [str(item).strip() for item in value if str(item).strip()]
    return [str(value).strip()]


def _stringify_mapping(value: Any) -> dict[str, str]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ValueError("expected an object/mapping")
    result: dict[str, str] = {}
    for key, item in value.items():
        key_str = str(key).strip()
        if not key_str:
            continue
        if isinstance(item, (dict, list)):
            import json

            result[key_str] = json.dumps(item, sort_keys=True)
        elif isinstance(item, bool):
            result[key_str] = "true" if item else "false"
        elif item is None:
            result[key_str] = ""
        else:
            result[key_str] = str(item).strip()
    return result


class EvidenceItem(BaseModel):
    source: EvidenceSource
    description: str = Field(min_length=1, max_length=4000)
    incident_id: str | None = Field(default=None, max_length=200)
    memory_fact_id: str | None = Field(default=None, max_length=200)
    observation: str | None = Field(default=None, max_length=2000)

    @field_validator("description", "incident_id", "memory_fact_id", "observation")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @model_validator(mode="after")
    def _historical_requires_incident_id(self) -> "EvidenceItem":
        if self.source == EvidenceSource.historical_evidence and not self.incident_id:
            raise ValueError("historical_evidence requires an incident_id from retrieved memories")
        return self


class RemediationAttempt(BaseModel):
    action: str = Field(min_length=1, max_length=1000)
    outcome: FeedbackStatus
    notes: str = ""
    side_effects: list[str] = Field(default_factory=list)
    prerequisites: list[str] = Field(default_factory=list)

    @field_validator("action", "notes")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()

    @field_validator("side_effects", "prerequisites", mode="before")
    @classmethod
    def _coerce_lists(cls, value: Any) -> list[str]:
        return _coerce_str_list(value)


class HistoricalExperience(BaseModel):
    incident_id: str = Field(min_length=1, max_length=200)
    timestamp: datetime | None = None
    service: str = Field(min_length=1, max_length=200)
    environment: str = "unknown"
    error_symptoms: list[str] = Field(default_factory=list)
    logs: list[str] = Field(default_factory=list)
    infrastructure_config: dict[str, str] = Field(default_factory=dict)
    software_versions: dict[str, str] = Field(default_factory=dict)
    root_cause: str = ""
    attempted_remediation: list[RemediationAttempt] = Field(default_factory=list)
    remediation_outcome: str = "unknown"
    side_effects: list[str] = Field(default_factory=list)
    verified_resolution: str = ""
    lessons_learned: str = ""
    prerequisites: list[str] = Field(default_factory=list)
    synthetic: bool = True
    verified: bool = True
    source: Literal["synthetic_seed", "engineer_feedback", "unknown"] = "unknown"

    @field_validator("incident_id", "service", "environment", "root_cause", "remediation_outcome",
                     "verified_resolution", "lessons_learned")
    @classmethod
    def _strip_strings(cls, value: str) -> str:
        return value.strip()

    @field_validator("error_symptoms", "logs", "side_effects", "prerequisites", mode="before")
    @classmethod
    def _coerce_lists(cls, value: Any) -> list[str]:
        return _coerce_str_list(value)

    @field_validator("infrastructure_config", "software_versions", mode="before")
    @classmethod
    def _coerce_maps(cls, value: Any) -> dict[str, str]:
        return _stringify_mapping(value)

    @field_validator("timestamp", mode="before")
    @classmethod
    def _empty_timestamp(cls, value: Any) -> Any:
        if value == "" or value is None:
            return None
        return value


class RetrievedExperience(BaseModel):
    experience: HistoricalExperience
    memory_fact_ids: list[str] = Field(default_factory=list)
    document_id: str | None = None
    relevance_score: float | None = None
    source: Literal["hindsight_recall"] = "hindsight_recall"


class IncidentCreate(BaseModel):
    title: str = Field(min_length=3, max_length=240)
    service: str = Field(min_length=1, max_length=200)
    environment: str = Field(default="production", min_length=1, max_length=100)
    severity: Severity = Severity.medium
    timestamp: datetime | None = Field(default_factory=utcnow)
    error_symptoms: list[str] = Field(default_factory=list)
    logs: list[str] = Field(default_factory=list)
    infrastructure_config: dict[str, str] = Field(default_factory=dict)
    software_versions: dict[str, str] = Field(default_factory=dict)
    additional_context: str | None = None
    tags: list[str] = Field(default_factory=list)

    @field_validator("title", "service", "environment", "additional_context")
    @classmethod
    def _strip_strings(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip()

    @field_validator("error_symptoms", "logs", "tags", mode="before")
    @classmethod
    def _coerce_lists(cls, value: Any) -> list[str]:
        return _coerce_str_list(value)

    @field_validator("infrastructure_config", "software_versions", mode="before")
    @classmethod
    def _coerce_maps(cls, value: Any) -> dict[str, str]:
        return _stringify_mapping(value)

    @model_validator(mode="after")
    def _require_symptoms_and_details(self) -> "IncidentCreate":
        if not self.error_symptoms:
            raise ValueError("at least one error symptom is required")
        if self.additional_context is not None and not self.additional_context:
            self.additional_context = None
        return self


class IncidentRecord(IncidentCreate):
    id: str
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
    status: Literal["new", "analyzed", "feedback_recorded"] = "new"


class RootCauseHypothesis(BaseModel):
    hypothesis: str = Field(min_length=1, max_length=2000)
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str = Field(min_length=1, max_length=4000)
    supporting_evidence: list[EvidenceItem] = Field(min_length=1)
    contradicting_evidence: list[EvidenceItem] = Field(default_factory=list)


class Recommendation(BaseModel):
    action: str = Field(min_length=1, max_length=1000)
    rationale: str = Field(min_length=1, max_length=4000)
    priority: int = Field(ge=1, le=5, default=3)
    risk_level: RiskLevel = RiskLevel.LOW
    historical_status: Literal["successful", "failed", "mixed", "untested"] = "untested"
    historically_failed: bool = False
    prerequisites: list[str] = Field(default_factory=list)
    verification_steps: list[str] = Field(default_factory=list)
    cautions: list[str] = Field(default_factory=list)
    evidence: list[EvidenceItem] = Field(min_length=1)


class LLMAnalysisDraft(BaseModel):
    summary: str = Field(min_length=1, max_length=6000)
    root_cause_hypotheses: list[RootCauseHypothesis] = Field(min_length=1)
    recommendations: list[Recommendation] = Field(default_factory=list)
    additional_missing_evidence: list[str] = Field(default_factory=list)
    contradiction_notes: list[str] = Field(default_factory=list)


class RiskFinding(BaseModel):
    rule_id: str
    level: RiskLevel
    category: RiskCategory
    description: str
    related_incident_ids: list[str] = Field(default_factory=list)
    evidence_source: EvidenceSource = EvidenceSource.historical_evidence
    details: dict[str, Any] = Field(default_factory=dict)


class DangerousAction(BaseModel):
    action: str
    reason: str
    risk_level: RiskLevel
    related_incident_ids: list[str] = Field(default_factory=list)
    evidence_source: EvidenceSource = EvidenceSource.historical_evidence
    is_proposed: bool = False


class RiskAssessment(BaseModel):
    level: RiskLevel
    score: int = Field(ge=0, le=100)
    findings: list[RiskFinding] = Field(default_factory=list)
    dangerous_actions: list[DangerousAction] = Field(default_factory=list)
    missing_evidence: list[str] = Field(default_factory=list)
    advisory_notice: str = "NeverTwice is advisory only. It never executes production commands or remediation actions."
    assessed_at: datetime = Field(default_factory=utcnow)


class MemoryContextInfo(BaseModel):
    backend: Literal["hindsight"] = "hindsight"
    bank_id: str
    retrieved_memories: int = 0
    relevant_experiences: int = 0
    deduped_experiences: int = 0
    llm_context_experiences: int = 0
    cited_experience_ids: list[str] = Field(default_factory=list)
    recall_operation_id: str | None = None
    reflection_included: bool = False


class AnalysisRequest(BaseModel):
    include_reflection: bool = False
    reflect_budget: Literal["low", "mid", "high"] = "mid"


class MemoryRecallRequest(BaseModel):
    query: str | None = Field(default=None, max_length=4000)
    incident_id: str | None = None
    service: str | None = None
    error_symptoms: list[str] = Field(default_factory=list)
    infrastructure_config: dict[str, str] = Field(default_factory=dict)
    software_versions: dict[str, str] = Field(default_factory=dict)
    max_tokens: int = Field(default=4096, ge=256, le=16000)
    budget: Literal["low", "mid", "high"] = "mid"
    types: list[Literal["world", "experience", "observation"]] = Field(
        default_factory=lambda: ["world", "experience"]
    )
    tags: list[str] | None = None

    @field_validator("query", "service")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("error_symptoms", mode="before")
    @classmethod
    def _coerce_symptoms(cls, value: Any) -> list[str]:
        return _coerce_str_list(value)

    @field_validator("infrastructure_config", "software_versions", mode="before")
    @classmethod
    def _coerce_maps(cls, value: Any) -> dict[str, str]:
        return _stringify_mapping(value)

    @model_validator(mode="after")
    def _require_query_or_context(self) -> "MemoryRecallRequest":
        if not any([self.query, self.incident_id, self.service, self.error_symptoms]):
            raise ValueError("provide query, incident_id, service, or error_symptoms")
        return self


class RecalledMemory(BaseModel):
    id: str
    text: str
    type: str | None = None
    context: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    tags: list[str] = Field(default_factory=list)
    document_id: str | None = None
    incident_id: str | None = None
    occurred_start: str | None = None
    occurred_end: str | None = None
    mentioned_at: str | None = None
    proof_count: int | None = None
    scores: dict[str, float | None] = Field(default_factory=dict)


class MemoryRecallResponse(BaseModel):
    query: str
    results: list[RecalledMemory] = Field(default_factory=list)
    experiences: list[RetrievedExperience] = Field(default_factory=list)
    count: int = 0
    bank_id: str
    retrieved_at: datetime = Field(default_factory=utcnow)
    backend: Literal["hindsight"] = "hindsight"
    operation_id: str | None = None


class MemoryReflectRequest(BaseModel):
    query: str = Field(min_length=1, max_length=4000)
    incident_id: str | None = None
    context: str | None = Field(default=None, max_length=4000)
    budget: Literal["low", "mid", "high"] = "mid"
    tags: list[str] | None = None

    @field_validator("query", "context", "incident_id")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class MemoryReflectResponse(BaseModel):
    query: str
    text: str
    structured_output: dict[str, Any] | None = None
    based_on_memories: list[RecalledMemory] = Field(default_factory=list)
    usage: dict[str, Any] = Field(default_factory=dict)
    bank_id: str
    reflected_at: datetime = Field(default_factory=utcnow)
    backend: Literal["hindsight"] = "hindsight"
    operation_id: str | None = None
    memory_kind: Literal["inferred_reflection"] = "inferred_reflection"
    disclaimer: str = (
        "Reflections are AI-generated operational lessons inferred by Hindsight. "
        "They are not verified historical facts unless explicitly corroborated by cited memories."
    )


class MemoryOperationRecord(BaseModel):
    id: str
    operation: Literal["retain", "recall", "reflect", "bank_create"]
    bank_id: str
    incident_id: str | None = None
    status: Literal["success", "failed"]
    request_summary: str = ""
    response_summary: str = ""
    error: str | None = None
    latency_ms: int = 0
    external_id: str | None = None
    created_at: datetime = Field(default_factory=utcnow)


class MemoryHistoryResponse(BaseModel):
    items: list[MemoryOperationRecord] = Field(default_factory=list)
    count: int = 0
    limit: int = 50
    offset: int = 0


class FeedbackCreate(BaseModel):
    synthetic: bool = False
    demo_key: Literal["guided_demo"] | None = None
    status: FeedbackStatus
    attempted_action: str = Field(min_length=1, max_length=1000)
    actual_outcome: str = Field(min_length=1, max_length=4000)
    actual_root_cause: str = Field(min_length=1, max_length=4000)
    observations: list[str] = Field(default_factory=list)
    lessons_learned: str = Field(min_length=1, max_length=4000)
    side_effects: list[str] = Field(default_factory=list)
    verified_resolution: str | None = Field(default=None, max_length=4000)
    prerequisites: list[str] = Field(default_factory=list)
    verified_by: str = Field(min_length=1, max_length=200)
    engineer_notes: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _require_synthetic_guided_demo(self) -> "FeedbackCreate":
        if self.demo_key is not None and not self.synthetic:
            raise ValueError("Guided demo feedback must be marked synthetic.")
        return self

    @field_validator("attempted_action", "actual_outcome", "actual_root_cause", "lessons_learned",
                     "verified_by", "verified_resolution", "engineer_notes")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("observations", "side_effects", "prerequisites", mode="before")
    @classmethod
    def _coerce_lists(cls, value: Any) -> list[str]:
        return _coerce_str_list(value)


class MemorySyncStatus(BaseModel):
    status: Literal["synced", "failed"]
    memory_operation_id: str | None = None
    document_id: str | None = None
    error: str | None = None


class FeedbackRecord(FeedbackCreate):
    id: str
    incident_id: str
    created_at: datetime = Field(default_factory=utcnow)
    engineer_verified: bool = True
    memory_synced: bool = False
    memory_document_id: str | None = None


class FeedbackResponse(BaseModel):
    feedback: FeedbackRecord
    memory_sync: MemorySyncStatus


class RemediationAttemptRecord(BaseModel):
    id: str
    incident_id: str
    feedback_id: str | None = None
    action: str
    outcome: str
    notes: str = ""
    side_effects: list[str] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=utcnow)


class IncidentDetail(BaseModel):
    incident: IncidentRecord
    analyses: list["AnalysisResponse"] = Field(default_factory=list)
    feedback: list[FeedbackRecord] = Field(default_factory=list)
    remediation_attempts: list[RemediationAttemptRecord] = Field(default_factory=list)


class IncidentListResponse(BaseModel):
    items: list[IncidentRecord] = Field(default_factory=list)
    count: int = 0
    limit: int = 50
    offset: int = 0


class RiskCheckRequest(BaseModel):
    proposed_actions: list[str] = Field(default_factory=list)

    @field_validator("proposed_actions", mode="before")
    @classmethod
    def _coerce(cls, value: Any) -> list[str]:
        return _coerce_str_list(value)


class RiskCheckResponse(BaseModel):
    incident_id: str
    risk_assessment: RiskAssessment
    relevant_experiences: list[RetrievedExperience] = Field(default_factory=list)
    proposed_actions: list[str] = Field(default_factory=list)
    checked_at: datetime = Field(default_factory=utcnow)
    operation_id: str | None = None
    advisory_notice: str = "NeverTwice is advisory only. It never executes production commands or remediation actions."


class AnalysisResponse(BaseModel):
    id: str
    incident_id: str
    created_at: datetime = Field(default_factory=utcnow)
    model: str
    memory: MemoryContextInfo
    summary: str
    root_cause_hypotheses: list[RootCauseHypothesis] = Field(default_factory=list)
    recommendations: list[Recommendation] = Field(default_factory=list)
    risky_actions: list[DangerousAction] = Field(default_factory=list)
    contradictions: list[RiskFinding] = Field(default_factory=list)
    missing_evidence: list[str] = Field(default_factory=list)
    contradiction_notes: list[str] = Field(default_factory=list)
    historical_experiences_used: list[RetrievedExperience] = Field(default_factory=list)
    risk_assessment: RiskAssessment
    reflection: MemoryReflectResponse | None = None
    provenance_warnings: list[str] = Field(default_factory=list)
    advisory_notice: str = "NeverTwice is advisory only. It never executes production commands or remediation actions."


class GroundTruth(BaseModel):
    expected_root_cause: str | None = None
    expected_root_cause_keywords: list[str] = Field(default_factory=list)
    expected_failed_actions: list[str] = Field(default_factory=list)
    expected_contradiction: bool | None = None
    expected_context_mismatch: bool | None = None
    relevant_incident_ids: list[str] = Field(default_factory=list)
    notes: str = ""


class EvaluationCompareRequest(BaseModel):
    incident_id: str | None = None
    incident: IncidentCreate | None = None
    ground_truth: GroundTruth | None = None
    include_reflection: bool = False

    @model_validator(mode="after")
    def _require_target(self) -> "EvaluationCompareRequest":
        if not self.incident_id and self.incident is None:
            raise ValueError("provide incident_id or incident")
        return self


class SystemOutput(BaseModel):
    system: Literal["stateless_baseline", "nevertwice"]
    summary: str
    root_cause_hypotheses: list[RootCauseHypothesis] = Field(default_factory=list)
    recommendations: list[Recommendation] = Field(default_factory=list)
    additional_missing_evidence: list[str] = Field(default_factory=list)
    contradiction_notes: list[str] = Field(default_factory=list)
    risky_actions: list[DangerousAction] = Field(default_factory=list)
    contradictions: list[RiskFinding] = Field(default_factory=list)
    risk_assessment: RiskAssessment | None = None
    retrieved_experience_ids: list[str] = Field(default_factory=list)
    provenance_warnings: list[str] = Field(default_factory=list)


class MetricResult(BaseModel):
    name: str
    value: float | None = None
    method: Literal["rule_based", "manual_assessment"] = "rule_based"
    status: Literal["computed", "not_computed", "manual_assessment_required"] = "computed"
    explanation: str = ""
    higher_is_better: bool | None = None


class EvaluationMetrics(BaseModel):
    baseline: dict[str, MetricResult] = Field(default_factory=dict)
    nevertwice: dict[str, MetricResult] = Field(default_factory=dict)
    deltas: dict[str, float | None] = Field(default_factory=dict)
    manual_assessment: list[MetricResult] = Field(default_factory=list)
    metric_definitions: dict[str, str] = Field(default_factory=dict)


class EvaluationResult(BaseModel):
    id: str
    incident_id: str
    created_at: datetime = Field(default_factory=utcnow)
    model: str
    ground_truth: GroundTruth | None = None
    baseline: SystemOutput
    nevertwice: SystemOutput
    nevertwice_analysis_id: str | None = None
    metrics: EvaluationMetrics
    notes: list[str] = Field(default_factory=list)


class EvaluationListResponse(BaseModel):
    items: list[EvaluationResult] = Field(default_factory=list)
    count: int = 0
    limit: int = 20
    offset: int = 0


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    app: str
    version: str
    app_env: str
    database: Literal["ok", "error"]
    database_backend: Literal["sqlite", "postgres"]
    access_required: bool
    hindsight_configured: bool
    groq_configured: bool
    hindsight_bank_id: str
    mocks_allowed: bool
    timestamp: datetime = Field(default_factory=utcnow)


class AccessSessionRequest(BaseModel):
    password: SecretStr = Field(min_length=1, max_length=512)


class AccessSessionStatus(BaseModel):
    required: bool
    authenticated: bool


class ErrorBody(BaseModel):
    code: str
    message: str
    details: Any = None
    retryable: bool = False


class ErrorResponse(BaseModel):
    error: ErrorBody


IncidentDetail.model_rebuild()
