from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from typing import Any

from app.config import Settings
from app.database import Database
from app.errors import HindsightError, NotFoundError
from app.schemas import (
    AnalysisRequest,
    AnalysisResponse,
    DangerousAction,
    EvidenceItem,
    EvidenceSource,
    FeedbackCreate,
    FeedbackRecord,
    FeedbackResponse,
    FeedbackStatus,
    HistoricalExperience,
    IncidentCreate,
    IncidentDetail,
    IncidentListResponse,
    IncidentRecord,
    LLMAnalysisDraft,
    MemoryContextInfo,
    MemoryHistoryResponse,
    MemoryOperationRecord,
    MemoryRecallRequest,
    MemoryRecallResponse,
    MemoryReflectRequest,
    MemoryReflectResponse,
    MemorySyncStatus,
    Recommendation,
    RemediationAttempt,
    RemediationAttemptRecord,
    RetrievedExperience,
    RiskAssessment,
    RiskCategory,
    RiskCheckRequest,
    RiskCheckResponse,
    RiskFinding,
    RiskLevel,
    max_risk,
)
from app.services.hindsight_service import HindsightService
from app.services.llm_service import LLMAnalysisResult, LLMService, PromptPackage
from app.services.memory_utils import (
    actions_match,
    build_recall_query,
    dedupe_experiences,
    sanitize_incident,
)
from app.services.risk_engine import assess_risk
from app.services.sanitize import redact_text


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _unpack_llm_result(
    result: LLMAnalysisResult
    | LLMAnalysisDraft
    | tuple[LLMAnalysisDraft, PromptPackage | None],
) -> tuple[LLMAnalysisDraft, PromptPackage | None]:
    if isinstance(result, LLMAnalysisResult):
        return result.draft, result.package
    if isinstance(result, tuple):
        draft, package = result
        return draft, package if isinstance(package, PromptPackage) else None
    return result, None


class IncidentAgent:
    def __init__(
        self,
        settings: Settings,
        db: Database,
        hindsight: HindsightService,
        llm: LLMService,
    ) -> None:
        self.settings = settings
        self.db = db
        self.hindsight = hindsight
        self.llm = llm

    # ---------- persistence / incidents ----------

    def create_incident(self, payload: IncidentCreate) -> IncidentRecord:
        now = _utcnow()
        incident = IncidentRecord(
            **payload.model_dump(),
            id=_new_id("inc"),
            created_at=now,
            updated_at=now,
            status="new",
        )
        return self.db.create_incident(incident)

    def get_incident(self, incident_id: str) -> IncidentRecord:
        incident = self.db.get_incident(incident_id)
        if incident is None:
            raise NotFoundError(
                f"Incident '{incident_id}' was not found.", details={"incident_id": incident_id}
            )
        return incident

    def list_incidents(self, limit: int = 50, offset: int = 0) -> IncidentListResponse:
        items, total = self.db.list_incidents(limit=limit, offset=offset)
        return IncidentListResponse(items=items, count=total, limit=limit, offset=offset)

    def get_incident_detail(self, incident_id: str) -> IncidentDetail:
        incident = self.get_incident(incident_id)
        return IncidentDetail(
            incident=incident,
            analyses=self.db.list_analyses(incident_id),
            feedback=self.db.list_feedback(incident_id),
            remediation_attempts=self.db.list_remediation_attempts(incident_id),
        )

    # ---------- memory audit helpers ----------

    def _record_memory_op(
        self,
        operation: str,
        *,
        incident_id: str | None,
        status: str,
        request_summary: str,
        response_summary: str = "",
        error: str | None = None,
        latency_ms: int = 0,
        external_id: str | None = None,
    ) -> MemoryOperationRecord:
        record = MemoryOperationRecord(
            id=_new_id("mem"),
            operation=operation,
            bank_id=self.settings.hindsight_bank_id,
            incident_id=incident_id,
            status=status,
            request_summary=redact_text(request_summary)[:500],
            response_summary=redact_text(response_summary)[:500],
            error=redact_text(error)[:500] if error else None,
            latency_ms=max(0, latency_ms),
            external_id=external_id,
            created_at=_utcnow(),
        )
        return self.db.record_memory_operation(record)

    async def _recall_for_incident(
        self, incident: IncidentCreate | IncidentRecord
    ) -> tuple[list, list[RetrievedExperience], MemoryOperationRecord]:
        query = build_recall_query(incident)
        incident_id = getattr(incident, "id", None)
        started = time.perf_counter()
        try:
            outcome = await self.hindsight.recall(query)
        except HindsightError as exc:
            latency = int((time.perf_counter() - started) * 1000)
            self._record_memory_op(
                "recall",
                incident_id=incident_id,
                status="failed",
                request_summary=query[:500],
                error=f"{exc.code}: {exc.message}",
                latency_ms=latency,
            )
            raise
        latency = int((time.perf_counter() - started) * 1000)
        record = self._record_memory_op(
            "recall",
            incident_id=incident_id,
            status="success",
            request_summary=query[:500],
            response_summary=(
                f"retrieved_memories={len(outcome.memories)} "
                f"relevant_experiences={len(outcome.experiences)}"
            ),
            latency_ms=latency,
        )
        return outcome.memories, dedupe_experiences(outcome.experiences), record

    # ---------- provenance and risk post-processing ----------

    def _enforce_provenance(
        self,
        draft: LLMAnalysisDraft,
        experiences: list[RetrievedExperience],
    ) -> tuple[LLMAnalysisDraft, list[str]]:
        warnings: list[str] = []
        allowed_ids = {item.experience.incident_id for item in experiences if item.experience.incident_id}
        fact_ids_by_incident = {
            item.experience.incident_id: set(item.memory_fact_ids) for item in experiences
        }

        def fix_items(items: list[EvidenceItem], where: str) -> list[EvidenceItem]:
            fixed: list[EvidenceItem] = []
            for item in items:
                if item.source != EvidenceSource.historical_evidence:
                    fixed.append(item)
                    continue
                incident_ref = item.incident_id
                if not incident_ref or incident_ref not in allowed_ids:
                    label = redact_text(incident_ref or "missing")[:80]
                    warnings.append(
                        f"Unsupported historical citation '{label}' in {where} was downgraded to ai_inference "
                        "because it was not present in retrieved Hindsight experiences."
                    )
                    fixed.append(
                        item.model_copy(
                            update={
                                "source": EvidenceSource.ai_inference,
                                "incident_id": None,
                                "memory_fact_id": None,
                            }
                        )
                    )
                    continue
                updates: dict[str, Any] = {}
                if item.memory_fact_id and item.memory_fact_id not in fact_ids_by_incident.get(
                    incident_ref, set()
                ):
                    fact_label = redact_text(item.memory_fact_id)[:80]
                    warnings.append(
                        f"Historical citation for '{incident_ref}' referenced unknown memory fact "
                        f"'{fact_label}'; the fact id was removed but the incident citation was kept."
                    )
                    updates["memory_fact_id"] = None
                fixed.append(item.model_copy(update=updates) if updates else item)
            return fixed

        hypotheses = []
        for hypothesis in draft.root_cause_hypotheses:
            hypotheses.append(
                hypothesis.model_copy(
                    update={
                        "supporting_evidence": fix_items(
                            list(hypothesis.supporting_evidence),
                            f"hypothesis '{hypothesis.hypothesis[:80]}'",
                        ),
                        "contradicting_evidence": fix_items(
                            list(hypothesis.contradicting_evidence),
                            f"contradicting evidence for '{hypothesis.hypothesis[:80]}'",
                        ),
                    }
                )
            )
        recommendations = []
        for recommendation in draft.recommendations:
            recommendations.append(
                recommendation.model_copy(
                    update={
                        "evidence": fix_items(
                            list(recommendation.evidence),
                            f"recommendation '{recommendation.action[:80]}'",
                        )
                    }
                )
            )
        updated = draft.model_copy(
            update={
                "root_cause_hypotheses": hypotheses,
                "recommendations": recommendations,
            }
        )
        return updated, warnings

    @staticmethod
    def _cited_experience_ids(draft: LLMAnalysisDraft) -> list[str]:
        cited_ids: list[str] = []
        for hypothesis in draft.root_cause_hypotheses:
            evidence_items = [
                *hypothesis.supporting_evidence,
                *hypothesis.contradicting_evidence,
            ]
            for item in evidence_items:
                if (
                    item.source == EvidenceSource.historical_evidence
                    and item.incident_id
                    and item.incident_id not in cited_ids
                ):
                    cited_ids.append(item.incident_id)
        for recommendation in draft.recommendations:
            for item in recommendation.evidence:
                if (
                    item.source == EvidenceSource.historical_evidence
                    and item.incident_id
                    and item.incident_id not in cited_ids
                ):
                    cited_ids.append(item.incident_id)
        return cited_ids

    def _apply_risk_flags(
        self,
        draft: LLMAnalysisDraft,
        risk_assessment: RiskAssessment,
    ) -> LLMAnalysisDraft:
        hard_failed: list[tuple[str, RiskFinding]] = []
        mixed: list[tuple[str, RiskFinding]] = []
        contextual: list[tuple[str, RiskFinding]] = []
        for finding in risk_assessment.findings:
            action = str(finding.details.get("action") or "")
            if finding.category == RiskCategory.conflicting_outcomes and action:
                mixed.append((action, finding))
            elif (
                finding.category
                in {RiskCategory.repeated_failed_remediation, RiskCategory.observed_side_effect}
                and action
            ):
                hard_failed.append((action, finding))
            elif finding.category in {
                RiskCategory.infrastructure_mismatch,
                RiskCategory.version_mismatch,
                RiskCategory.missing_prerequisite,
            }:
                for candidate in finding.details.get("historical_actions") or []:
                    contextual.append((str(candidate), finding))

        updated_recommendations: list[Recommendation] = []
        for recommendation in draft.recommendations:
            cautions = list(recommendation.cautions)
            updates: dict[str, Any] = {}
            risk_level = recommendation.risk_level
            historical_status = recommendation.historical_status
            historically_failed = recommendation.historically_failed

            def add_caution(text: str) -> None:
                if text and text not in cautions:
                    cautions.append(text)

            matching_dangerous: list[DangerousAction] = [
                dangerous
                for dangerous in risk_assessment.dangerous_actions
                if actions_match(recommendation.action, dangerous.action)
            ]
            for dangerous in matching_dangerous:
                risk_level = max_risk(risk_level, dangerous.risk_level)
                add_caution(dangerous.reason)

            matching_hard = [
                finding for action, finding in hard_failed if actions_match(recommendation.action, action)
            ]
            for finding in matching_hard:
                historically_failed = True
                historical_status = "failed"
                risk_level = max_risk(risk_level, finding.level)
                add_caution(finding.description)

            matching_mixed = [
                finding for action, finding in mixed if actions_match(recommendation.action, action)
            ]
            for finding in matching_mixed:
                historically_failed = True
                if historical_status != "failed":
                    historical_status = "mixed"
                risk_level = max_risk(risk_level, finding.level)
                add_caution(finding.description)

            for action, finding in contextual:
                if actions_match(recommendation.action, action):
                    risk_level = max_risk(risk_level, finding.level)
                    add_caution(finding.description)

            if historically_failed and historical_status == "untested":
                historical_status = "failed"

            updates["risk_level"] = risk_level
            updates["historical_status"] = historical_status
            updates["historically_failed"] = historically_failed
            updates["cautions"] = cautions
            updated_recommendations.append(recommendation.model_copy(update=updates))

        return draft.model_copy(update={"recommendations": updated_recommendations})

    # ---------- analysis ----------

    async def analyze_incident(
        self, incident_id: str, request: AnalysisRequest | None = None
    ) -> AnalysisResponse:
        request = request or AnalysisRequest()
        incident = self.get_incident(incident_id)
        memories, experiences, recall_op = await self._recall_for_incident(incident)
        prior_feedback = self.db.list_feedback_by_service(incident.service)
        preliminary_risk = assess_risk(
            incident, experiences, proposed_actions=[], prior_feedback=prior_feedback
        )

        warnings: list[str] = []
        reflection_response: MemoryReflectResponse | None = None
        reflection_text: str | None = None
        if request.include_reflection:
            reflect_query = (
                "Extract failure lessons, context dependencies, and safer alternatives relevant to "
                "this incident from historical operational memory:\n" + build_recall_query(incident)
            )
            started = time.perf_counter()
            try:
                reflected = await self.hindsight.reflect(
                    reflect_query, budget=request.reflect_budget
                )
            except HindsightError as exc:
                latency = int((time.perf_counter() - started) * 1000)
                self._record_memory_op(
                    "reflect",
                    incident_id=incident.id,
                    status="failed",
                    request_summary=reflect_query[:500],
                    error=f"{exc.code}: {exc.message}",
                    latency_ms=latency,
                )
                warnings.append(
                    f"Hindsight reflection failed ({exc.code}); analysis continued without an AI-inferred "
                    "reflection and historical facts were not fabricated."
                )
            else:
                latency = int((time.perf_counter() - started) * 1000)
                reflect_op = self._record_memory_op(
                    "reflect",
                    incident_id=incident.id,
                    status="success",
                    request_summary=reflect_query[:500],
                    response_summary=f"based_on_memories={len(reflected['based_on_memories'])}",
                    latency_ms=latency,
                )
                reflection_text = reflected["text"]
                reflection_response = MemoryReflectResponse(
                    query=reflect_query,
                    text=reflected["text"],
                    structured_output=reflected.get("structured_output"),
                    based_on_memories=reflected.get("based_on_memories") or [],
                    usage=reflected.get("usage") or {},
                    bank_id=self.settings.hindsight_bank_id,
                    operation_id=reflect_op.id,
                )

        generated = await self.llm.generate_analysis(
            incident,
            experiences=experiences,
            risk_assessment=preliminary_risk,
            baseline=False,
            reflection_text=reflection_text,
        )
        draft, prompt_package = _unpack_llm_result(generated)
        draft, provenance_warnings = self._enforce_provenance(draft, experiences)
        warnings.extend(provenance_warnings)

        proposed_actions = [rec.action for rec in draft.recommendations]
        final_risk = assess_risk(
            incident,
            experiences,
            proposed_actions=proposed_actions,
            prior_feedback=prior_feedback,
        )
        draft = self._apply_risk_flags(draft, final_risk)

        missing_evidence: list[str] = []
        for item in [*final_risk.missing_evidence, *draft.additional_missing_evidence]:
            if item and item not in missing_evidence:
                missing_evidence.append(item)
        contradictions = [
            finding
            for finding in final_risk.findings
            if finding.category == RiskCategory.conflicting_outcomes
        ]
        analysis = AnalysisResponse(
            id=_new_id("ana"),
            incident_id=incident.id,
            created_at=_utcnow(),
            model=self.llm.model,
            memory=MemoryContextInfo(
                bank_id=self.settings.hindsight_bank_id,
                retrieved_memories=len(memories),
                relevant_experiences=len(experiences),
                deduped_experiences=len(experiences),
                llm_context_experiences=(
                    prompt_package.selected_experiences
                    if prompt_package is not None
                    else len(experiences)
                ),
                cited_experience_ids=self._cited_experience_ids(draft),
                recall_operation_id=recall_op.id,
                reflection_included=reflection_response is not None,
            ),
            summary=draft.summary,
            root_cause_hypotheses=draft.root_cause_hypotheses,
            recommendations=draft.recommendations,
            risky_actions=final_risk.dangerous_actions,
            contradictions=contradictions,
            missing_evidence=missing_evidence,
            contradiction_notes=draft.contradiction_notes,
            historical_experiences_used=experiences,
            risk_assessment=final_risk,
            reflection=reflection_response,
            provenance_warnings=warnings,
        )
        self.db.save_analysis(analysis)
        self.db.update_incident_status(incident.id, "analyzed")
        return analysis

    async def generate_baseline(
        self, incident: IncidentCreate | IncidentRecord
    ) -> tuple[LLMAnalysisDraft, list[str]]:
        generated = await self.llm.generate_analysis(
            incident, experiences=[], risk_assessment=None, baseline=True, reflection_text=None
        )
        draft, _package = _unpack_llm_result(generated)
        filtered, warnings = self._enforce_provenance(draft, [])
        return filtered, warnings

    # ---------- feedback ----------

    async def record_feedback(
        self, incident_id: str, payload: FeedbackCreate
    ) -> FeedbackResponse:
        incident = self.get_incident(incident_id)
        now = _utcnow()
        feedback_id = _new_id("fb")
        attempt_id = _new_id("att")
        feedback = FeedbackRecord(
            **payload.model_dump(),
            id=feedback_id,
            incident_id=incident.id,
            created_at=now,
            engineer_verified=not payload.synthetic,
            memory_synced=False,
            memory_document_id=None,
        )
        attempt = RemediationAttemptRecord(
            id=attempt_id,
            incident_id=incident.id,
            feedback_id=feedback_id,
            action=payload.attempted_action,
            outcome=payload.status.value,
            notes=payload.actual_outcome,
            side_effects=list(payload.side_effects),
            created_at=now,
        )
        self.db.save_feedback(feedback, attempt)

        experience = HistoricalExperience(
            incident_id=incident.id,
            timestamp=now,
            service=incident.service,
            environment=incident.environment,
            error_symptoms=list(incident.error_symptoms),
            logs=list(incident.logs),
            infrastructure_config=dict(incident.infrastructure_config),
            software_versions=dict(incident.software_versions),
            root_cause=payload.actual_root_cause,
            attempted_remediation=[
                RemediationAttempt(
                    action=payload.attempted_action,
                    outcome=payload.status,
                    notes=payload.actual_outcome,
                    side_effects=list(payload.side_effects),
                    prerequisites=list(payload.prerequisites),
                )
            ],
            remediation_outcome=payload.status.value,
            side_effects=list(payload.side_effects),
            verified_resolution=payload.verified_resolution or "",
            lessons_learned=payload.lessons_learned,
            prerequisites=list(payload.prerequisites),
            synthetic=payload.synthetic,
            verified=not payload.synthetic,
            source="synthetic_seed" if payload.synthetic else "engineer_feedback",
        )
        if payload.demo_key == "guided_demo":
            document_id = "nevertwice-guided-demo-feedback"
        elif payload.synthetic:
            document_id = f"nevertwice-demo-{incident.id}"
        else:
            document_id = f"nevertwice-feedback-{feedback_id}"
        started = time.perf_counter()
        try:
            result = await self.hindsight.retain_experience(
                experience,
                document_id=document_id,
                update_mode="replace" if payload.synthetic else None,
            )
        except HindsightError as exc:
            latency = int((time.perf_counter() - started) * 1000)
            op = self._record_memory_op(
                "retain",
                incident_id=incident.id,
                status="failed",
                request_summary=f"feedback retain for incident {incident.id}",
                error=f"{exc.code}: {exc.message}",
                latency_ms=latency,
            )
            return FeedbackResponse(
                feedback=feedback,
                memory_sync=MemorySyncStatus(
                    status="failed",
                    memory_operation_id=op.id,
                    document_id=None,
                    error=f"{exc.code}: {exc.message} (feedback was saved locally and was not synced to Hindsight)",
                ),
            )
        latency = int((time.perf_counter() - started) * 1000)
        op = self._record_memory_op(
            "retain",
            incident_id=incident.id,
            status="success",
            request_summary=f"feedback retain for incident {incident.id}",
            response_summary=f"document_id={document_id} items_count={result.get('items_count', 0)}",
            latency_ms=latency,
            external_id=str(result.get("external_id") or document_id),
        )
        self.db.update_feedback_memory_sync(feedback_id, True, document_id)
        updated_feedback = feedback.model_copy(
            update={"memory_synced": True, "memory_document_id": document_id}
        )
        return FeedbackResponse(
            feedback=updated_feedback,
            memory_sync=MemorySyncStatus(
                status="synced",
                memory_operation_id=op.id,
                document_id=document_id,
                error=None,
            ),
        )

    # ---------- risk check ----------

    async def risk_check(
        self, incident_id: str, payload: RiskCheckRequest
    ) -> RiskCheckResponse:
        incident = self.get_incident(incident_id)
        _, experiences, recall_op = await self._recall_for_incident(incident)
        prior_feedback = self.db.list_feedback_by_service(incident.service)
        risk_assessment = assess_risk(
            incident,
            experiences,
            proposed_actions=payload.proposed_actions,
            prior_feedback=prior_feedback,
        )
        return RiskCheckResponse(
            incident_id=incident.id,
            risk_assessment=risk_assessment,
            relevant_experiences=experiences,
            proposed_actions=payload.proposed_actions,
            checked_at=_utcnow(),
            operation_id=recall_op.id,
        )

    # ---------- memory endpoints ----------

    async def recall_memory(self, request: MemoryRecallRequest) -> MemoryRecallResponse:
        query = build_recall_query(request)
        started = time.perf_counter()
        try:
            outcome = await self.hindsight.recall(
                query,
                max_tokens=request.max_tokens,
                budget=request.budget,
                types=list(request.types),
                tags=request.tags,
            )
        except HindsightError as exc:
            latency = int((time.perf_counter() - started) * 1000)
            self._record_memory_op(
                "recall",
                incident_id=request.incident_id,
                status="failed",
                request_summary=query[:500],
                error=f"{exc.code}: {exc.message}",
                latency_ms=latency,
            )
            raise
        latency = int((time.perf_counter() - started) * 1000)
        op = self._record_memory_op(
            "recall",
            incident_id=request.incident_id,
            status="success",
            request_summary=query[:500],
            response_summary=(
                f"retrieved_memories={len(outcome.memories)} "
                f"relevant_experiences={len(outcome.experiences)}"
            ),
            latency_ms=latency,
        )
        experiences = dedupe_experiences(outcome.experiences)
        return MemoryRecallResponse(
            query=query,
            results=outcome.memories,
            experiences=experiences,
            count=len(outcome.memories),
            bank_id=self.settings.hindsight_bank_id,
            retrieved_at=_utcnow(),
            operation_id=op.id,
        )

    async def reflect_memory(self, request: MemoryReflectRequest) -> MemoryReflectResponse:
        query = redact_text(request.query)[:4000]
        started = time.perf_counter()
        try:
            result = await self.hindsight.reflect(
                query, budget=request.budget, context=request.context, tags=request.tags
            )
        except HindsightError as exc:
            latency = int((time.perf_counter() - started) * 1000)
            self._record_memory_op(
                "reflect",
                incident_id=request.incident_id,
                status="failed",
                request_summary=query[:500],
                error=f"{exc.code}: {exc.message}",
                latency_ms=latency,
            )
            raise
        latency = int((time.perf_counter() - started) * 1000)
        op = self._record_memory_op(
            "reflect",
            incident_id=request.incident_id,
            status="success",
            request_summary=query[:500],
            response_summary=f"based_on_memories={len(result.get('based_on_memories') or [])}",
            latency_ms=latency,
            external_id=result.get("operation_id") if isinstance(result.get("operation_id"), str) else None,
        )
        return MemoryReflectResponse(
            query=query,
            text=result["text"],
            structured_output=result.get("structured_output"),
            based_on_memories=result.get("based_on_memories") or [],
            usage=result.get("usage") or {},
            bank_id=self.settings.hindsight_bank_id,
            reflected_at=_utcnow(),
            operation_id=op.id,
        )

    def memory_history(
        self,
        *,
        limit: int = 50,
        offset: int = 0,
        operation: str | None = None,
        incident_id: str | None = None,
    ) -> MemoryHistoryResponse:
        items, total = self.db.list_memory_operations(
            limit=limit, offset=offset, operation=operation, incident_id=incident_id
        )
        return MemoryHistoryResponse(items=items, count=total, limit=limit, offset=offset)
