from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import Settings
from app.errors import LLMError
from app.schemas import (
    FeedbackStatus,
    HistoricalExperience,
    IncidentCreate,
    RemediationAttempt,
    RetrievedExperience,
    DangerousAction,
    RiskAssessment,
    RiskCategory,
    RiskFinding,
    RiskLevel,
)
from app.services.llm_service import (
    LLMService,
    estimate_tokens_from_chars,
    extract_token_limits,
    is_context_too_large_error,
)
from app.services.memory_utils import (
    build_memory_prompt_payload,
    compact_retrieved_experience,
    dedupe_experiences,
    rank_experiences_for_incident,
)


def _incident() -> IncidentCreate:
    return IncidentCreate.model_validate(
        {
            "title": "Redis OOM and session loss",
            "service": "payments-cache",
            "environment": "production",
            "severity": "critical",
            "error_symptoms": [
                "OOM command not allowed when used memory > maxmemory",
                "active sessions dropped",
            ],
            "logs": ["Redis log: OOM command not allowed when used memory > 'maxmemory'"],
            "infrastructure_config": {
                "cache": "redis",
                "redis_mode": "standalone",
                "maxmemory_policy": "noeviction",
            },
            "software_versions": {"redis": "7.2", "app": "payments-api 2.8.1"},
            "additional_context": "OOM began after deploy",
            "tags": ["redis", "oom"],
        }
    )


def _experience(
    incident_id: str,
    *,
    service: str = "payments-cache",
    environment: str = "production",
    symptom: str = "OOM command not allowed when used memory > maxmemory",
    root_cause: str = "Session keys missing TTL",
    action: str = "Restart Redis pods",
    outcome: FeedbackStatus = FeedbackStatus.failed,
    notes: str = "Did not fix root cause",
) -> HistoricalExperience:
    return HistoricalExperience(
        incident_id=incident_id,
        timestamp=datetime.now(timezone.utc),
        service=service,
        environment=environment,
        error_symptoms=[symptom],
        logs=["sample log"],
        infrastructure_config={"cache": "redis", "maxmemory_policy": "noeviction"},
        software_versions={"redis": "7.2"},
        root_cause=root_cause,
        attempted_remediation=[
            RemediationAttempt(
                action=action,
                outcome=outcome,
                notes=notes,
                side_effects=["active sessions dropped"],
                prerequisites=["check memory"],
            )
        ],
        remediation_outcome=outcome.value,
        side_effects=["active sessions dropped"],
        verified_resolution="Set TTLs and eviction policy",
        lessons_learned="Do not restart blindly; fix TTLs.",
        prerequisites=["session TTL configured"],
        synthetic=True,
        verified=True,
        source="synthetic_seed",
    )


def test_rank_experiences_prefers_relevant_service_and_symptoms() -> None:
    incident = _incident()
    relevant = RetrievedExperience(experience=_experience("inc-relevant"), relevance_score=0.2)
    irrelevant = RetrievedExperience(
        experience=_experience(
            "inc-irrelevant",
            service="billing-db",
            environment="staging",
            symptom="connection pool exhausted",
            root_cause="DB max connections",
            action="Increase pool",
        ),
        relevance_score=0.9,
    )

    ranked = rank_experiences_for_incident(incident, [irrelevant, relevant])
    assert [item.experience.incident_id for item in ranked] == ["inc-relevant", "inc-irrelevant"]


def test_dedupe_experiences_keeps_first_instance() -> None:
    exp = _experience("same")
    deduped = dedupe_experiences(
        [
            RetrievedExperience(experience=exp, relevance_score=0.1),
            RetrievedExperience(experience=exp, relevance_score=0.9),
        ]
    )
    assert len(deduped) == 1
    assert deduped[0].experience.incident_id == "same"


def test_compact_experience_preserves_critical_fields() -> None:
    exp = _experience("inc-1")
    payload = compact_retrieved_experience(
        RetrievedExperience(experience=exp, memory_fact_ids=["m1", "m2"], relevance_score=0.5),
        max_chars=500,
    )
    assert payload["incident_id"] == "inc-1"
    assert payload["root_cause"]
    assert payload["attempted_remediation"][0]["action"] == "Restart Redis pods"
    assert payload["attempted_remediation"][0]["outcome"] == "failed"
    assert payload["attempted_remediation"][0]["side_effects"] == ["active sessions dropped"]
    assert payload["verified_resolution"]
    assert payload["lessons_learned"]
    assert payload["memory_fact_ids"] == ["m1", "m2"]


def test_compact_experience_preserves_conflicting_outcomes() -> None:
    failed = _experience("inc-failed", action="Restart Redis pods", outcome=FeedbackStatus.failed, notes="sessions lost")
    success = _experience("inc-success", action="Enable volatile-lru and set TTL", outcome=FeedbackStatus.successful, notes="resolved")
    failed_p = compact_retrieved_experience(RetrievedExperience(experience=failed), max_chars=600)
    success_p = compact_retrieved_experience(RetrievedExperience(experience=success), max_chars=600)
    assert failed_p["attempted_remediation"][0]["outcome"] == "failed"
    assert success_p["attempted_remediation"][0]["outcome"] == "successful"
    assert failed_p["remediation_outcome"] == "failed"
    assert success_p["remediation_outcome"] == "successful"


def test_build_memory_prompt_payload_respects_total_budget() -> None:
    experiences = [
        RetrievedExperience(experience=_experience(f"inc-{i}", notes="x" * 400), relevance_score=1.0 - i * 0.01)
        for i in range(8)
    ]
    payload, meta = build_memory_prompt_payload(
        experiences,
        max_experiences=5,
        per_experience_char_budget=500,
        total_char_budget=1400,
    )
    assert 1 <= len(payload) <= 5
    assert meta["selected_experiences"] == len(payload)
    assert meta["dropped_experiences"] >= 1
    # rough bound: serialized payload should be near budget
    import json

    assert len(json.dumps(payload)) <= 1600


def test_risk_prompt_compaction_keeps_critical_history_within_context_budget() -> None:
    categories = list(RiskCategory)
    findings = [
        RiskFinding(
            rule_id=f"risk-{index}",
            level=RiskLevel.HIGH,
            category=categories[index % len(categories)],
            description=f"Historical risk {index}: " + "x" * 1200,
            related_incident_ids=[f"incident-{item}" for item in range(12)],
            details={
                "action": f"action-{index}",
                "prerequisite": f"prerequisite-{index}",
                "failure_count": 3,
                "failed_incident_ids": [f"failed-{item}" for item in range(12)],
                "context_differences": [f"context-{item}" for item in range(12)],
                "side_effects": [f"side-effect-{item}" for item in range(12)],
                "large_payload": "x" * 3000,
            },
        )
        for index in range(39)
    ]
    assessment = RiskAssessment(
        level=RiskLevel.CRITICAL,
        score=95,
        findings=findings,
        dangerous_actions=[
            DangerousAction(
                action=f"dangerous-action-{index}",
                reason="Historical failure detail " + "x" * 500,
                risk_level=RiskLevel.HIGH,
                related_incident_ids=[f"incident-{item}" for item in range(12)],
            )
            for index in range(11)
        ],
        missing_evidence=["verify current topology " + "x" * 500 for _ in range(8)],
    )
    service = LLMService(
        Settings(
            groq_api_key="test",
            groq_context_token_limit=8000,
            groq_output_token_budget=1400,
            groq_prompt_safety_margin_tokens=300,
            groq_memory_max_experiences=5,
            groq_memory_min_experiences=1,
            groq_memory_experience_char_budget=2500,
            groq_memory_total_char_budget=5000,
        ),
        client=object(),
    )

    package = service._build_prompt_package(
        _incident(),
        [],
        assessment,
        False,
        None,
        max_experiences=5,
        per_experience_char_budget=2500,
        total_char_budget=5000,
    )
    prompt = package.messages[1]["content"]

    assert package.budget.estimated_prompt_tokens <= 8000
    assert (
        package.budget.estimated_prompt_tokens
        + package.budget.output_budget_tokens
        + package.budget.safety_margin_tokens
        <= 8000
    )
    assert "action-0" in prompt
    assert "prerequisite-5" in prompt
    assert "failed-0" in prompt
    assert "side-effect-0" in prompt
    assert len(prompt) < 30000


def test_extract_token_limits_from_groq_message() -> None:
    msg = "Limit 8000, Requested 23507, please reduce your message size"
    limits = extract_token_limits(msg)
    assert limits == {"limit_tokens": 8000, "requested_tokens": 23507}


def test_is_context_too_large_error_detects_413() -> None:
    class E(Exception):
        status_code = 413
        body = {"error": {"message": "Request too large for model", "type": "tokens"}}

    assert is_context_too_large_error(E())


class _TooLargeThenSuccessClient:
    def __init__(self) -> None:
        self.calls = 0
        self.chat = self
        self.completions = self

    async def create(self, **kwargs):
        self.calls += 1
        messages = kwargs["messages"]
        total = len(str(messages))
        # Fail first oversized call, succeed when prompt was reduced.
        if self.calls == 1:
            err = Exception("too large")
            err.status_code = 413
            err.body = {
                "error": {
                    "message": "Request too large for model `openai/gpt-oss-120b`: Limit 8000, Requested 12000, please reduce your message size and try again.",
                    "type": "tokens",
                    "code": "rate_limit_exceeded",
                }
            }
            raise err
        # sanity: second call should be smaller
        assert total < 12000
        class _Msg:
            content = '{"summary":"ok","root_cause_hypotheses":[{"hypothesis":"OOM from missing TTL","confidence":0.8,"rationale":"logs show OOM","supporting_evidence":[{"source":"current_observation","description":"OOM log","incident_id":null,"memory_fact_id":null,"observation":"oom"}],"contradicting_evidence":[]}],"recommendations":[{"action":"Set TTLs","rationale":"prevents growth","priority":1,"risk_level":"LOW","historical_status":"untested","historically_failed":false,"prerequisites":[],"verification_steps":["check ttl"],"cautions":[],"evidence":[{"source":"current_observation","description":"symptom","incident_id":null,"memory_fact_id":null,"observation":"oom"}]}],"additional_missing_evidence":[],"contradiction_notes":[] }'
        class _Choice:
            message = _Msg()
        class _Resp:
            choices = [_Choice()]
        return _Resp()



def test_generate_analysis_retries_once_on_context_too_large() -> None:
    async def run() -> None:
        settings = Settings(groq_api_key="test", groq_context_token_limit=8000, groq_output_token_budget=1000, groq_prompt_safety_margin_tokens=200, groq_memory_max_experiences=5, groq_memory_min_experiences=1, groq_memory_experience_char_budget=900, groq_memory_total_char_budget=4000)
        client = _TooLargeThenSuccessClient()
        service = LLMService(settings, client=client)
        incident = _incident()
        experiences = [RetrievedExperience(experience=_experience(f"inc-{i}", notes="N" * 1500), relevance_score=1.0) for i in range(5)]
        draft, package = await service.generate_analysis(incident, experiences=experiences, risk_assessment=None, baseline=False)
        assert draft.summary == "ok"
        assert client.calls == 2
        assert package is not None
        assert package.selected_experiences <= 2
    import asyncio
    asyncio.run(run())


class _BaselineTooLargeThenSuccessClient:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.chat = self
        self.completions = self

    async def create(self, **kwargs):
        self.calls.append(kwargs)
        if len(self.calls) == 1:
            err = Exception("context too large")
            err.status_code = 413
            err.body = {"error": {"message": "Request too large for model"}}
            raise err
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content=_valid_analysis_json())
                )
            ]
        )


def test_baseline_context_retry_reduces_output_budget() -> None:
    async def run() -> None:
        client = _BaselineTooLargeThenSuccessClient()
        service = LLMService(
            Settings(
                groq_api_key="test",
                groq_context_token_limit=8000,
                groq_output_token_budget=1400,
                groq_prompt_safety_margin_tokens=300,
            ),
            client=client,
        )
        await service.generate_analysis(_incident(), baseline=True)
        assert len(client.calls) == 2
        assert client.calls[1]["max_completion_tokens"] < client.calls[0]["max_completion_tokens"]

    asyncio.run(run())


class _AlwaysTooLargeClient:
    def __init__(self) -> None:
        self.calls = 0
        self.chat = self
        self.completions = self
    async def create(self, **kwargs):
        self.calls += 1
        err = Exception("too large")
        err.status_code = 413
        err.body = {"error": {"message": "Request too large for model: Limit 8000, Requested 9000.", "type": "tokens"}}
        raise err


def test_generate_analysis_raises_after_single_context_retry() -> None:
    async def run() -> None:
        settings = Settings(groq_api_key="test", groq_context_token_limit=8000, groq_output_token_budget=1000, groq_prompt_safety_margin_tokens=200, groq_memory_max_experiences=2, groq_memory_min_experiences=1, groq_memory_experience_char_budget=500, groq_memory_total_char_budget=1000)
        service = LLMService(settings, client=_AlwaysTooLargeClient())
        incident = _incident()
        experiences = [RetrievedExperience(experience=_experience("inc-1"), relevance_score=1.0)]
        with pytest.raises(LLMError) as exc:
            await service.generate_analysis(incident, experiences=experiences, risk_assessment=None, baseline=False)
        assert exc.value.code == "LLM_CONTEXT_TOO_LARGE"
        assert exc.value.status_code == 413
        assert exc.value.details["limit_tokens"] == 8000
        assert exc.value.details["requested_tokens"] == 9000
        assert service._client.calls == 2
    import asyncio
    asyncio.run(run())


def _valid_analysis_json(**overrides: Any) -> str:
    payload: dict[str, Any] = {
        "summary": "Cache memory pressure requires TTL verification.",
        "root_cause_hypotheses": [
            {
                "hypothesis": "Session keys lack TTLs",
                "confidence": 0.75,
                "rationale": "OOM and eviction symptoms point to unbounded session keys.",
                "supporting_evidence": [
                    {
                        "source": "current_observation",
                        "description": "Incident reports cache OOM and eviction.",
                    }
                ],
                "contradicting_evidence": [],
            }
        ],
        "recommendations": [],
        "additional_missing_evidence": [],
        "contradiction_notes": [],
    }
    payload.update(overrides)
    return json.dumps(payload)


def _provider_error(
    *,
    status: int = 400,
    code: str | None = "json_validate_failed",
    error_type: str = "invalid_request_error",
    message: str = (
        "Failed to validate JSON. Please adjust your prompt. "
        "See 'failed_generation' for more details."
    ),
    failed_generation: str | None = None,
) -> Exception:
    error: Exception = Exception(message)
    error.status_code = status  # type: ignore[attr-defined]
    error_body: dict[str, Any] = {
        "message": message,
        "type": error_type,
        "param": None,
    }
    if code is not None:
        error_body["code"] = code
    if failed_generation is not None:
        error_body["failed_generation"] = failed_generation
    error.body = {"error": error_body}  # type: ignore[attr-defined]
    return error


class _ScriptedGroqClient:
    def __init__(self, responses: list[Any]) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, Any]] = []
        self.chat = self
        self.completions = self

    async def create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        if isinstance(item, str):
            item = {"content": item}
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    finish_reason=item.get("finish_reason", "stop"),
                    message=SimpleNamespace(content=item.get("content")),
                )
            ],
            usage=item.get("usage"),
        )


def _structured_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "app_env": "test",
        "groq_api_key": "test-groq-key",
        "groq_model": "openai/gpt-oss-120b",
    }
    values.update(overrides)
    return Settings(**values)


def test_generate_analysis_uses_max_completion_tokens_and_low_effort_for_gpt_oss() -> None:
    client = _ScriptedGroqClient([_valid_analysis_json()])
    service = LLMService(_structured_settings(), client=client)
    draft, _package = asyncio.run(
        service.generate_analysis(_incident(), baseline=True)
    )
    assert draft.summary.startswith("Cache memory pressure")
    call = client.calls[0]
    assert call["max_completion_tokens"] == 2400
    assert "max_tokens" not in call
    assert call["reasoning_effort"] == "low"
    assert call["response_format"] == {"type": "json_object"}


def test_generate_analysis_omits_reasoning_effort_for_non_reasoning_model() -> None:
    client = _ScriptedGroqClient([_valid_analysis_json()])
    settings = _structured_settings(groq_model="test-model")
    service = LLMService(settings, client=client)
    asyncio.run(service.generate_analysis(_incident(), baseline=True))
    assert "reasoning_effort" not in client.calls[0]


def test_generate_analysis_recovers_once_from_json_validate_failed() -> None:
    partial = '{"summary": "partial'
    client = _ScriptedGroqClient(
        [
            _provider_error(failed_generation=partial),
            _valid_analysis_json(),
        ]
    )
    settings = _structured_settings()
    service = LLMService(settings, client=client)
    draft, package = asyncio.run(
        service.generate_analysis(_incident(), baseline=True)
    )
    assert draft.summary.startswith("Cache memory pressure")
    assert package is not None
    assert len(client.calls) == 2
    first, second = client.calls
    assert first["max_completion_tokens"] == 2400
    assert second["max_completion_tokens"] > first["max_completion_tokens"]
    assert second["reasoning_effort"] == "low"
    assert package.budget.output_budget_tokens == second["max_completion_tokens"]
    assert second["messages"][-2] == {"role": "assistant", "content": partial}
    assert "single recovery attempt" in second["messages"][-1]["content"]
    request_tokens = estimate_tokens_from_chars(
        len(json.dumps(second["messages"], ensure_ascii=False, default=str))
    )
    assert (
        request_tokens
        + second["max_completion_tokens"]
        + settings.groq_prompt_safety_margin_tokens
        <= settings.groq_context_token_limit
    )


def test_generate_analysis_fails_after_single_structured_recovery() -> None:
    client = _ScriptedGroqClient(
        [
            _provider_error(failed_generation='{"summary": "partial'),
            _provider_error(failed_generation='{"summary": "still partial'),
        ]
    )
    service = LLMService(_structured_settings(), client=client)
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(service.generate_analysis(_incident(), baseline=True))
    exc = exc_info.value
    assert exc.code == "LLM_STRUCTURED_OUTPUT_FAILED"
    assert exc.status_code == 502
    assert exc.retryable is True
    assert exc.details["attempts"] == 2
    assert exc.details["recovery_attempted"] is True
    assert exc.details["provider_code"] == "json_validate_failed"
    assert len(client.calls) == 2


def test_generate_analysis_recovers_once_from_truncated_completion() -> None:
    client = _ScriptedGroqClient(
        [
            {
                "content": '{"summary": "truncated completion',
                "finish_reason": "length",
            },
            _valid_analysis_json(),
        ]
    )
    service = LLMService(_structured_settings(), client=client)
    draft, package = asyncio.run(
        service.generate_analysis(_incident(), baseline=True)
    )
    assert draft.summary.startswith("Cache memory pressure")
    assert package is not None
    assert len(client.calls) == 2
    assert client.calls[1]["max_completion_tokens"] > client.calls[0]["max_completion_tokens"]
    assert client.calls[1]["messages"][-2]["role"] == "assistant"
    assert "truncated completion" in client.calls[1]["messages"][-2]["content"]
    assert "finish_reason=length" in client.calls[1]["messages"][-1]["content"]


def test_generate_analysis_fails_after_single_truncation_recovery() -> None:
    client = _ScriptedGroqClient(
        [
            {"content": '{"summary": "truncated', "finish_reason": "length"},
            {"content": '{"summary": "still truncated', "finish_reason": "length"},
        ]
    )
    service = LLMService(_structured_settings(), client=client)
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(service.generate_analysis(_incident(), baseline=True))
    exc = exc_info.value
    assert exc.code == "LLM_OUTPUT_TRUNCATED"
    assert exc.status_code == 502
    assert exc.retryable is True
    assert exc.details["attempts"] == 2
    assert exc.details["recovery_attempted"] is True
    assert len(client.calls) == 2


@pytest.mark.parametrize(
    ("error", "expected_code", "retryable"),
    [
        (
            _provider_error(
                status=401,
                code="invalid_api_key",
                error_type="authentication_error",
                message="Invalid API key",
            ),
            "LLM_AUTH_FAILED",
            False,
        ),
        (
            _provider_error(
                status=400,
                code="invalid_request_error",
                error_type="invalid_request_error",
                message="Bad request parameter.",
            ),
            "LLM_REQUEST_REJECTED",
            False,
        ),
        (
            _provider_error(
                status=400,
                code="model_not_found",
                error_type="invalid_request_error",
                message="The model does not exist.",
            ),
            "LLM_MODEL_UNAVAILABLE",
            False,
        ),
    ],
)
def test_generate_analysis_does_not_retry_non_recoverable_provider_errors(
    error: Exception, expected_code: str, retryable: bool
) -> None:
    client = _ScriptedGroqClient([error])
    service = LLMService(_structured_settings(), client=client)
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(service.generate_analysis(_incident(), baseline=True))
    assert exc_info.value.code == expected_code
    assert exc_info.value.retryable is retryable
    assert len(client.calls) == 1


def test_structured_recovery_respects_context_budget_cap() -> None:
    client = _ScriptedGroqClient(
        [
            _provider_error(failed_generation="x" * 2400),
            _valid_analysis_json(),
        ]
    )
    settings = _structured_settings(
        groq_context_token_limit=3000,
        groq_output_token_budget=1400,
        groq_prompt_safety_margin_tokens=300,
    )
    service = LLMService(settings, client=client)
    draft, package = asyncio.run(
        service.generate_analysis(_incident(), baseline=True)
    )
    assert draft.summary.startswith("Cache memory pressure")
    assert package is not None
    second = client.calls[1]
    assert second["max_completion_tokens"] <= settings.groq_context_token_limit
    request_tokens = estimate_tokens_from_chars(
        len(json.dumps(second["messages"], ensure_ascii=False, default=str))
    )
    assert request_tokens + second["max_completion_tokens"] <= settings.groq_context_token_limit


def test_system_prompt_requires_supported_recommendations_without_fabrication() -> None:
    from app.services.llm_service import SYSTEM_PROMPT

    prompt = SYSTEM_PROMPT.lower()
    assert "never return an empty recommendations list" in prompt
    assert "verification-first steps" in prompt
    assert "return [] and explain the specific missing evidence" in prompt
    assert "do not fabricate incident ids" in prompt
