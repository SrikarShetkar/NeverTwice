from __future__ import annotations

from typing import Any

from app.errors import HindsightError, LLMError
from app.schemas import (
    EvidenceItem,
    EvidenceSource,
    HistoricalExperience,
    LLMAnalysisDraft,
    RecalledMemory,
    Recommendation,
    RetrievedExperience,
    RootCauseHypothesis,
)
from app.services.hindsight_service import RecallOutcome
from app.services.memory_utils import experience_document_id, experience_to_memory_text


class FakeHindsightService:
    def __init__(
        self,
        experiences: list[HistoricalExperience] | None = None,
        *,
        fail_recall: Exception | None = None,
        fail_reflect: Exception | None = None,
        fail_retain: Exception | None = None,
    ) -> None:
        self.experiences = list(experiences or [])
        self.fail_recall = fail_recall
        self.fail_reflect = fail_reflect
        self.fail_retain = fail_retain
        self.configured = True
        self.recall_calls: list[dict[str, Any]] = []
        self.reflect_calls: list[dict[str, Any]] = []
        self.retain_calls: list[dict[str, Any]] = []

    def _memories(self) -> list[RecalledMemory]:
        memories: list[RecalledMemory] = []
        for experience in self.experiences:
            memories.append(
                RecalledMemory(
                    id=f"fact-{experience.incident_id}",
                    text=experience_to_memory_text(experience),
                    type="experience",
                    metadata={"incident_id": experience.incident_id},
                    document_id=experience_document_id(experience),
                    incident_id=experience.incident_id,
                    scores={"final": 0.9},
                )
            )
        return memories

    async def recall(self, query: str, **kwargs: Any) -> RecallOutcome:
        self.recall_calls.append({"query": query, **kwargs})
        if self.fail_recall is not None:
            raise self.fail_recall
        unique: dict[str, RetrievedExperience] = {}
        for experience in self.experiences:
            unique[experience.incident_id] = RetrievedExperience(
                experience=experience,
                memory_fact_ids=[f"fact-{experience.incident_id}"],
                document_id=experience_document_id(experience),
                relevance_score=0.9,
            )
        return RecallOutcome(memories=self._memories(), experiences=list(unique.values()))

    async def reflect(
        self, query: str, *, budget: str = "mid", context: str | None = None, tags: list[str] | None = None
    ) -> dict[str, Any]:
        self.reflect_calls.append(
            {"query": query, "budget": budget, "context": context, "tags": tags}
        )
        if self.fail_reflect is not None:
            raise self.fail_reflect
        return {
            "text": "Inferred lesson: verify key TTLs and environment before reusing cache policy changes.",
            "structured_output": {"lesson": "verify context before remediation"},
            "based_on_memories": self._memories(),
            "usage": {"total_tokens": 42},
            "operation_id": "reflect-op-1",
        }

    async def retain_experience(
        self,
        experience: HistoricalExperience,
        *,
        document_id: str | None = None,
        update_mode: str | None = None,
    ) -> dict[str, Any]:
        self.retain_calls.append(
            {
                "experience": experience,
                "document_id": document_id,
                "update_mode": update_mode,
            }
        )
        if self.fail_retain is not None:
            raise self.fail_retain
        return {
            "success": True,
            "bank_id": "test-bank",
            "document_id": document_id,
            "items_count": 1,
            "operation_id": "retain-op-1",
            "external_id": document_id,
        }


class FakeLLMService:
    def __init__(
        self,
        *,
        recommend_action: str = "Restart Redis pods",
        ghost_citation: bool = False,
        fail: Exception | None = None,
    ) -> None:
        self.model = "fake-model"
        self.configured = True
        self.recommend_action = recommend_action
        self.ghost_citation = ghost_citation
        self.fail = fail
        self.calls: list[dict[str, Any]] = []

    async def generate_analysis(
        self,
        incident: Any,
        experiences: list[RetrievedExperience] | None = None,
        risk_assessment: Any = None,
        *,
        baseline: bool = False,
        reflection_text: str | None = None,
    ) -> LLMAnalysisDraft:
        experiences = experiences or []
        self.calls.append(
            {
                "incident_id": getattr(incident, "id", None),
                "baseline": baseline,
                "experience_ids": [item.experience.incident_id for item in experiences],
                "reflection_text": reflection_text,
                "risk_level": getattr(risk_assessment, "level", None),
            }
        )
        if self.fail is not None:
            raise self.fail
        current_evidence = EvidenceItem(
            source=EvidenceSource.current_observation,
            description=f"Incident '{incident.title}' reports: {'; '.join(incident.error_symptoms)}",
        )
        if not baseline and experiences:
            first = experiences[0]
            primary_evidence = EvidenceItem(
                source=EvidenceSource.historical_evidence,
                description=(
                    f"Historical incident {first.experience.incident_id}: "
                    f"{first.experience.root_cause or first.experience.lessons_learned}"
                ),
                incident_id=first.experience.incident_id,
            )
        else:
            primary_evidence = current_evidence
        supporting_evidence = [primary_evidence]
        recommendation_evidence = [primary_evidence]
        if self.ghost_citation:
            ghost = EvidenceItem(
                source=EvidenceSource.historical_evidence,
                description="Invented historical failure that was never retrieved.",
                incident_id="syn-ghost-999",
            )
            supporting_evidence.append(ghost)
            recommendation_evidence = [primary_evidence, ghost]
        draft = LLMAnalysisDraft(
            summary=(
                f"Analysis for {incident.service} in {incident.environment}: eviction and TTL-related "
                "memory pressure requires context verification."
            ),
            root_cause_hypotheses=[
                RootCauseHypothesis(
                    hypothesis="Session TTL and eviction policy issue causes memory pressure",
                    confidence=0.72 if not baseline else 0.55,
                    rationale="Symptoms mention cache OOM and session eviction behavior.",
                    supporting_evidence=supporting_evidence,
                    contradicting_evidence=[],
                )
            ],
            recommendations=[
                Recommendation(
                    action=self.recommend_action,
                    rationale="Restarting may temporarily clear memory pressure, but history must be checked.",
                    priority=1,
                    risk_level="MEDIUM",
                    historical_status="untested",
                    historically_failed=False,
                    prerequisites=["Confirm rollback path exists."],
                    verification_steps=["Compare current environment with historical context before any action."],
                    cautions=[],
                    evidence=recommendation_evidence,
                )
            ],
            additional_missing_evidence=["Confirm peak traffic profile."],
            contradiction_notes=[],
        )
        return draft, None


def redis_incident_payload() -> dict[str, Any]:
    return {
        "title": "OOM on payments-cache cluster with active sessions",
        "service": "payments-cache",
        "environment": "production",
        "severity": "critical",
        "timestamp": "2026-01-12T10:00:00Z",
        "error_symptoms": [
            "OOM command not allowed when used memory > 'maxmemory'",
            "Customer login loops after Redis evictions",
        ],
        "logs": [
            "OOM command not allowed when used memory > maxmemory",
            "session keys missing TTL; evictions rising",
        ],
        "infrastructure_config": {
            "cache_mode": "redis-cluster",
            "cluster_mode": "clustered",
            "deployment_type": "self-managed",
        },
        "software_versions": {"redis": "7.2.1"},
        "additional_context": "Peak traffic; sessions use key prefix sess: with no TTL.",
        "tags": ["redis", "oom", "cache"],
    }


def feedback_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "status": "failed",
        "attempted_action": "Restart Redis pods",
        "actual_outcome": "Restart did not stop eviction storm.",
        "actual_root_cause": "Session keys without TTL shared a Redis cluster with cache keys.",
        "observations": ["Evictions returned after restart."],
        "lessons_learned": "Verify key TTLs before restarting cache nodes.",
        "side_effects": ["sessions dropped"],
        "verified_resolution": "Enabled volatile-lru and set TTLs.",
        "prerequisites": ["Confirm TTLs on session keys."],
        "verified_by": "engineer@example.com",
        "engineer_notes": "Validated in staging.",
    }
    payload.update(overrides)
    return payload


__all__ = [
    "FakeHindsightService",
    "FakeLLMService",
    "HindsightError",
    "LLMError",
    "feedback_payload",
    "redis_incident_payload",
]
