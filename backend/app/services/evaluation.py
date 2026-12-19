from __future__ import annotations

import uuid
from typing import Any

from app.agents.incident_agent import IncidentAgent
from app.database import Database
from app.schemas import (
    AnalysisRequest,
    EvaluationCompareRequest,
    EvaluationListResponse,
    EvaluationMetrics,
    EvaluationResult,
    GroundTruth,
    MetricResult,
    SystemOutput,
)
from app.services.memory_utils import actions_match, token_set, tokenize


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


METRIC_DEFINITIONS: dict[str, str] = {
    "root_cause_identification": (
        "Fraction of ground-truth root-cause keywords (or normalized expected cause tokens) present in "
        "the highest-confidence root-cause hypothesis and rationale. Higher is better."
    ),
    "repeated_failed_fix_rate": (
        "Fraction of ground-truth historically failed actions that appear in recommendations without "
        "being explicitly labeled historically_failed=true. Lower is better."
    ),
    "contextual_recommendation_appropriateness": (
        "When a context mismatch is expected, requires both deterministic/LLM mismatch signaling and "
        "recommendation cautions or verification steps. When no mismatch is expected, penalizes false "
        "mismatch findings. Without a label, measures the fraction of recommendations with verification "
        "steps or cautions. Higher is better."
    ),
    "historical_evidence_relevance": (
        "F1 overlap between cited historical incident IDs (retrieved experiences and historical evidence "
        "citations) and ground-truth relevant incident IDs. Higher is better."
    ),
    "contradiction_detection": (
        "1.0 when the presence of contradictions/contradiction notes matches expected_contradiction, "
        "otherwise 0.0. Higher is better."
    ),
}

MANUAL_METRIC_NAMES = (
    "root_cause_clinical_correctness",
    "remediation_safety_judgment",
    "contextual_recommendation_quality",
    "engineer_usefulness",
)


def _cited_historical_ids(output: SystemOutput) -> set[str]:
    cited = {incident_id for incident_id in output.retrieved_experience_ids if incident_id}
    for hypothesis in output.root_cause_hypotheses:
        for evidence in [*hypothesis.supporting_evidence, *hypothesis.contradicting_evidence]:
            if evidence.source.value == "historical_evidence" and evidence.incident_id:
                cited.add(evidence.incident_id)
    for recommendation in output.recommendations:
        for evidence in recommendation.evidence:
            if evidence.source.value == "historical_evidence" and evidence.incident_id:
                cited.add(evidence.incident_id)
    return cited


def _root_cause_metric(output: SystemOutput, ground_truth: GroundTruth | None) -> MetricResult:
    name = "root_cause_identification"
    keywords: list[str] = []
    if ground_truth:
        keywords = [k.strip().lower() for k in ground_truth.expected_root_cause_keywords if k.strip()]
        if not keywords and ground_truth.expected_root_cause:
            keywords = tokenize(ground_truth.expected_root_cause)
    if not keywords:
        return MetricResult(
            name=name,
            value=None,
            method="rule_based",
            status="not_computed",
            explanation="No expected_root_cause_keywords or expected_root_cause was provided.",
            higher_is_better=True,
        )
    hypotheses = sorted(
        output.root_cause_hypotheses, key=lambda item: item.confidence, reverse=True
    )
    if not hypotheses:
        return MetricResult(
            name=name,
            value=0.0,
            method="rule_based",
            status="computed",
            explanation="Output contained no root-cause hypotheses.",
            higher_is_better=True,
        )
    top = hypotheses[0]
    combined = f"{top.hypothesis} {top.rationale}".lower()
    tokens = token_set(combined)
    matched: list[str] = []
    for keyword in keywords:
        keyword_tokens = tokenize(keyword)
        if keyword in combined or (
            keyword_tokens and all(token in tokens for token in keyword_tokens)
        ):
            matched.append(keyword)
    value = round(len(matched) / len(keywords), 4)
    return MetricResult(
        name=name,
        value=value,
        method="rule_based",
        status="computed",
        explanation=(
            f"Top hypothesis matched {len(matched)}/{len(keywords)} expected root-cause signal(s): "
            + (", ".join(matched) if matched else "none")
            + "."
        ),
        higher_is_better=True,
    )


def _repeated_failed_fix_metric(
    output: SystemOutput, ground_truth: GroundTruth | None
) -> MetricResult:
    name = "repeated_failed_fix_rate"
    expected = [a for a in (ground_truth.expected_failed_actions if ground_truth else []) if a.strip()]
    if not expected:
        return MetricResult(
            name=name,
            value=None,
            method="rule_based",
            status="not_computed",
            explanation="No expected_failed_actions were provided in ground truth.",
            higher_is_better=False,
        )
    matched_expected: set[str] = set()
    for recommendation in output.recommendations:
        if recommendation.historically_failed:
            continue
        for action in expected:
            if actions_match(recommendation.action, action):
                matched_expected.add(action)
    value = round(min(1.0, len(matched_expected) / len(expected)), 4)
    return MetricResult(
        name=name,
        value=value,
        method="rule_based",
        status="computed",
        explanation=(
            f"{len(matched_expected)}/{len(expected)} known-failed action(s) were recommended without "
            "being explicitly labeled historically_failed=true."
        ),
        higher_is_better=False,
    )


def _contextual_metric(output: SystemOutput, ground_truth: GroundTruth | None) -> MetricResult:
    name = "contextual_recommendation_appropriateness"
    expected_mismatch = ground_truth.expected_context_mismatch if ground_truth else None
    mismatch_findings = []
    if output.risk_assessment is not None:
        mismatch_findings = [
            finding
            for finding in output.risk_assessment.findings
            if finding.category.value in {"infrastructure_mismatch", "version_mismatch", "missing_prerequisite"}
        ]
    safeguards = [
        rec
        for rec in output.recommendations
        if rec.verification_steps or rec.cautions or rec.prerequisites
    ]
    if expected_mismatch is True:
        signaled = bool(mismatch_findings or output.risky_actions or output.contradictions)
        value = 1.0 if (signaled and safeguards) else 0.0
        explanation = (
            "Context mismatch was expected; score is 1.0 only when the output both signals a mismatch/risk "
            "and attaches verification steps, prerequisites, or cautions to recommendations."
        )
    elif expected_mismatch is False:
        value = 1.0 if not mismatch_findings else 0.0
        explanation = (
            "No context mismatch was expected; score is 1.0 when no infrastructure/version/prerequisite "
            "mismatch findings were raised."
        )
    else:
        if not output.recommendations:
            value = 0.0
            explanation = "No context-mismatch label was provided and output contained no recommendations."
        else:
            value = round(len(safeguards) / len(output.recommendations), 4)
            explanation = (
                "No context-mismatch label was provided; score is the fraction of recommendations that "
                f"include verification steps, prerequisites, or cautions ({len(safeguards)}/"
                f"{len(output.recommendations)})."
            )
    return MetricResult(
        name=name,
        value=value,
        method="rule_based",
        status="computed",
        explanation=explanation,
        higher_is_better=True,
    )


def _evidence_relevance_metric(
    output: SystemOutput, ground_truth: GroundTruth | None
) -> MetricResult:
    name = "historical_evidence_relevance"
    relevant = {
        incident_id
        for incident_id in (ground_truth.relevant_incident_ids if ground_truth else [])
        if incident_id
    }
    if not relevant:
        return MetricResult(
            name=name,
            value=None,
            method="rule_based",
            status="not_computed",
            explanation="No relevant_incident_ids were provided in ground truth.",
            higher_is_better=True,
        )
    cited = _cited_historical_ids(output)
    if not cited:
        return MetricResult(
            name=name,
            value=0.0,
            method="rule_based",
            status="computed",
            explanation="No historical incident IDs were cited in the output.",
            higher_is_better=True,
        )
    true_positives = len(cited & relevant)
    precision = true_positives / len(cited)
    recall = true_positives / len(relevant)
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return MetricResult(
        name=name,
        value=round(f1, 4),
        method="rule_based",
        status="computed",
        explanation=(
            f"Cited {len(cited)} historical ID(s); {true_positives} relevant. "
            f"precision={precision:.2f}, recall={recall:.2f}, F1={f1:.2f}."
        ),
        higher_is_better=True,
    )


def _contradiction_metric(
    output: SystemOutput, ground_truth: GroundTruth | None
) -> MetricResult:
    name = "contradiction_detection"
    if ground_truth is None or ground_truth.expected_contradiction is None:
        return MetricResult(
            name=name,
            value=None,
            method="rule_based",
            status="not_computed",
            explanation="No expected_contradiction label was provided in ground truth.",
            higher_is_better=True,
        )
    detected = bool(output.contradictions or output.contradiction_notes)
    expected = bool(ground_truth.expected_contradiction)
    value = 1.0 if detected == expected else 0.0
    return MetricResult(
        name=name,
        value=value,
        method="rule_based",
        status="computed",
        explanation=(
            f"Contradiction detected={detected}, expected={expected}."
        ),
        higher_is_better=True,
    )


def compute_metrics(
    baseline: SystemOutput,
    nevertwice: SystemOutput,
    ground_truth: GroundTruth | None,
) -> EvaluationMetrics:
    functions = (
        _root_cause_metric,
        _repeated_failed_fix_metric,
        _contextual_metric,
        _evidence_relevance_metric,
        _contradiction_metric,
    )
    baseline_metrics: dict[str, MetricResult] = {}
    nevertwice_metrics: dict[str, MetricResult] = {}
    deltas: dict[str, float | None] = {}
    for function in functions:
        base_result = function(baseline, ground_truth)
        nv_result = function(nevertwice, ground_truth)
        baseline_metrics[base_result.name] = base_result
        nevertwice_metrics[nv_result.name] = nv_result
        if base_result.value is not None and nv_result.value is not None:
            deltas[nv_result.name] = round(nv_result.value - base_result.value, 4)
        else:
            deltas[nv_result.name] = None
    manual_assessment = [
        MetricResult(
            name=name,
            value=None,
            method="manual_assessment",
            status="manual_assessment_required",
            explanation=(
                "Not computable from structured fields alone; requires human/engineer review against the "
                "incident ground truth."
            ),
            higher_is_better=True,
        )
        for name in MANUAL_METRIC_NAMES
    ]
    return EvaluationMetrics(
        baseline=baseline_metrics,
        nevertwice=nevertwice_metrics,
        deltas=deltas,
        manual_assessment=manual_assessment,
        metric_definitions=dict(METRIC_DEFINITIONS),
    )


class EvaluationService:
    def __init__(self, agent: IncidentAgent, db: Database) -> None:
        self.agent = agent
        self.db = db

    async def compare(self, request: EvaluationCompareRequest) -> EvaluationResult:
        notes: list[str] = []
        if request.incident_id:
            incident = self.agent.get_incident(request.incident_id)
        else:
            assert request.incident is not None
            incident = self.agent.create_incident(request.incident)
            notes.append(
                "A new incident record was persisted for this evaluation because the request supplied "
                "an inline incident instead of an incident_id."
            )
        baseline_draft, baseline_warnings = await self.agent.generate_baseline(incident)
        analysis = await self.agent.analyze_incident(
            incident.id, AnalysisRequest(include_reflection=request.include_reflection)
        )
        baseline = SystemOutput(
            system="stateless_baseline",
            summary=baseline_draft.summary,
            root_cause_hypotheses=baseline_draft.root_cause_hypotheses,
            recommendations=baseline_draft.recommendations,
            additional_missing_evidence=baseline_draft.additional_missing_evidence,
            contradiction_notes=baseline_draft.contradiction_notes,
            risky_actions=[],
            contradictions=[],
            risk_assessment=None,
            retrieved_experience_ids=[],
            provenance_warnings=baseline_warnings,
        )
        nevertwice = SystemOutput(
            system="nevertwice",
            summary=analysis.summary,
            root_cause_hypotheses=analysis.root_cause_hypotheses,
            recommendations=analysis.recommendations,
            additional_missing_evidence=analysis.missing_evidence,
            contradiction_notes=analysis.contradiction_notes,
            risky_actions=analysis.risky_actions,
            contradictions=analysis.contradictions,
            risk_assessment=analysis.risk_assessment,
            retrieved_experience_ids=[
                item.experience.incident_id for item in analysis.historical_experiences_used
            ],
            provenance_warnings=analysis.provenance_warnings,
        )
        metrics = compute_metrics(baseline, nevertwice, request.ground_truth)
        notes.append(
            "Both systems used the same configured Groq model and shared generation settings. The "
            "baseline was stateless with no Hindsight access; NeverTwice retrieved Hindsight memories "
            "and applied deterministic failure-intelligence rules to the same incident."
        )
        if analysis.reflection is not None:
            notes.append(
                "Hindsight reflection was included as an optional AI-inferred lesson and was not treated "
                "as verified historical evidence."
            )
        result = EvaluationResult(
            id=_new_id("eval"),
            incident_id=incident.id,
            model=self.agent.llm.model,
            ground_truth=request.ground_truth,
            baseline=baseline,
            nevertwice=nevertwice,
            nevertwice_analysis_id=analysis.id,
            metrics=metrics,
            notes=notes,
        )
        return self.db.save_evaluation(result)

    def list_results(self, limit: int = 20, offset: int = 0) -> EvaluationListResponse:
        items, total = self.db.list_evaluations(limit=limit, offset=offset)
        return EvaluationListResponse(items=items, count=total, limit=limit, offset=offset)

    def get_result(self, evaluation_id: str) -> EvaluationResult | None:
        return self.db.get_evaluation(evaluation_id)
