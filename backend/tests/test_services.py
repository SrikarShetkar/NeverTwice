from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import Settings
from app.errors import HindsightError, LLMError
from app.schemas import FeedbackStatus, HistoricalExperience, IncidentCreate, RemediationAttempt
from app.services.hindsight_service import HindsightService
from app.services.llm_service import LLMService, parse_llm_analysis
from app.services.memory_utils import experience_metadata, experience_to_memory_text
from tests.fakes import redis_incident_payload


def make_test_settings() -> Settings:
    return Settings(
        app_env="test",
        allow_mocks=True,
        database_path=":memory:",
        hindsight_api_url="https://hindsight.test",
        hindsight_api_key="test-hindsight-key",
        hindsight_bank_id="test-bank",
        groq_api_key="test-groq-key",
        groq_model="test-model",
    )


def sample_experience() -> HistoricalExperience:
    return HistoricalExperience(
        incident_id="hist-1",
        service="payments-cache",
        environment="production",
        error_symptoms=["OOM command not allowed"],
        logs=["password=live-secret-value in log"],
        infrastructure_config={"cache_mode": "redis-cluster"},
        software_versions={"redis": "7.2.1"},
        root_cause="Session keys without TTL",
        attempted_remediation=[
            RemediationAttempt(action="Restart Redis pods", outcome=FeedbackStatus.failed)
        ],
        remediation_outcome="resolved",
        verified_resolution="Set volatile-lru with TTLs",
        lessons_learned="Check TTLs first",
        source="synthetic_seed",
    )


def valid_draft_json(**overrides: Any) -> str:
    payload: dict[str, Any] = {
        "summary": "Cache memory pressure requires TTL verification.",
        "root_cause_hypotheses": [
            {
                "hypothesis": "Session keys lack TTLs",
                "confidence": 0.7,
                "rationale": "Symptoms and logs point to unbounded sessions.",
                "supporting_evidence": [
                    {
                        "source": "current_observation",
                        "description": "Incident reports cache OOM and session eviction.",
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


class FakeGroqClient:
    def __init__(self, responses: list[Any]) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, Any]] = []
        self.chat = SimpleNamespace(
            completions=SimpleNamespace(create=self._create)
        )

    async def _create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=item))]
        )


def test_parse_llm_analysis_strips_code_fence_and_validates() -> None:
    content = "```json\n" + valid_draft_json() + "\n```"
    draft = parse_llm_analysis(content)
    assert draft.summary.startswith("Cache memory pressure")
    assert draft.root_cause_hypotheses[0].confidence == 0.7


def test_llm_service_repairs_invalid_response_once() -> None:
    client = FakeGroqClient(["not valid json", valid_draft_json()])
    service = LLMService(make_test_settings(), client=client)
    incident = IncidentCreate.model_validate(redis_incident_payload())
    draft = asyncio.run(service.generate_analysis(incident, baseline=True))
    assert draft.summary.startswith("Cache memory pressure")
    assert len(client.calls) == 2
    second_messages = client.calls[1]["messages"]
    assert second_messages[-1]["role"] == "user"
    assert "not valid against the required schema" in second_messages[-1]["content"]
    assert client.calls[0]["response_format"] == {"type": "json_object"}
    assert client.calls[0]["model"] == "test-model"


def test_llm_service_fails_after_bounded_invalid_response_retries() -> None:
    client = FakeGroqClient(["bad", '{"summary": ""}'])
    service = LLMService(make_test_settings(), client=client)
    incident = IncidentCreate.model_validate(redis_incident_payload())
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(service.generate_analysis(incident, baseline=True))
    exc = exc_info.value
    assert exc.code == "LLM_INVALID_RESPONSE"
    assert exc.status_code == 502
    assert exc.retryable is True
    assert exc.details["attempts"] == 2
    assert len(client.calls) == 2


def test_llm_service_maps_provider_errors_without_leaking_secret() -> None:
    class RateLimitError(Exception):
        status_code = 429

    client = FakeGroqClient([RateLimitError("secret gsk_shouldnotleak123456")])
    service = LLMService(make_test_settings(), client=client)
    incident = IncidentCreate.model_validate(redis_incident_payload())
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(service.generate_analysis(incident, baseline=True))
    exc = exc_info.value
    assert exc.code == "LLM_RATE_LIMITED"
    assert exc.status_code == 503
    assert exc.retryable is True
    assert "gsk_shouldnotleak" not in exc.message
    assert "gsk_shouldnotleak" not in str(exc.details)


def test_llm_service_unconfigured_fails_visibly() -> None:
    settings = Settings(app_env="test", allow_mocks=True, groq_api_key=None)
    service = LLMService(settings)
    incident = IncidentCreate.model_validate(redis_incident_payload())
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(service.generate_analysis(incident, baseline=True))
    assert exc_info.value.code == "LLM_NOT_CONFIGURED"
    assert exc_info.value.status_code == 503


class FakeHindsightClient:
    def __init__(
        self,
        *,
        experience: HistoricalExperience | None = None,
        retain_error: Exception | None = None,
        recall_error: Exception | None = None,
        reflect_error: Exception | None = None,
    ) -> None:
        self.experience = experience
        self.retain_error = retain_error
        self.recall_error = recall_error
        self.reflect_error = reflect_error
        self.bank_calls: list[dict[str, Any]] = []
        self.retain_calls: list[dict[str, Any]] = []
        self.recall_calls: list[dict[str, Any]] = []
        self.reflect_calls: list[dict[str, Any]] = []

    async def acreate_bank(self, **kwargs: Any) -> Any:
        self.bank_calls.append(kwargs)
        return SimpleNamespace(bank_id=kwargs["bank_id"])

    async def aretain(self, **kwargs: Any) -> Any:
        self.retain_calls.append(kwargs)
        if self.retain_error:
            raise self.retain_error
        return SimpleNamespace(success=True, items_count=1, operation_id="op-retain")

    async def arecall(self, **kwargs: Any) -> Any:
        self.recall_calls.append(kwargs)
        if self.recall_error:
            raise self.recall_error
        experience = self.experience
        assert experience is not None
        metadata = experience_metadata(experience)
        result = SimpleNamespace(
            id="fact-1",
            text="chunk memory fact",
            type="experience",
            context=None,
            metadata=metadata,
            tags=["nevertwice:experience"],
            document_id="nevertwice-experience-hist-1",
            chunk_id="chunk-1",
            scores={"final": 0.88},
            proof_count=1,
            occurred_start=None,
            occurred_end=None,
            mentioned_at=None,
        )
        chunk = SimpleNamespace(chunk_text=experience_to_memory_text(experience))
        return SimpleNamespace(results=[result], chunks={"chunk-1": chunk})

    async def areflect(self, **kwargs: Any) -> Any:
        self.reflect_calls.append(kwargs)
        if self.reflect_error:
            raise self.reflect_error
        fact = SimpleNamespace(
            id="fact-1",
            text="historical lesson",
            type="experience",
            context=None,
            metadata={"incident_id": "hist-1"},
            tags=["nevertwice:experience"],
            document_id="nevertwice-experience-hist-1",
            occurred_start=None,
            occurred_end=None,
            mentioned_at=None,
        )
        return SimpleNamespace(
            text="Inferred lesson from reflection.",
            structured_output={"lesson": "Verify TTLs"},
            based_on=SimpleNamespace(memories=[fact], mental_models=[], directives=[]),
            usage=SimpleNamespace(input_tokens=10, output_tokens=5, total_tokens=15),
        )


def test_hindsight_service_retain_redacts_and_creates_bank_once() -> None:
    experience = sample_experience()
    client = FakeHindsightClient(experience=experience)
    service = HindsightService(make_test_settings(), client=client)

    async def run() -> tuple[dict[str, Any], dict[str, Any]]:
        first = await service.retain_experience(
            experience, document_id="nevertwice-experience-hist-1", update_mode="replace"
        )
        second = await service.recall("Redis OOM")
        return first, second.__dict__

    retained, recalled = asyncio.run(run())
    assert retained["success"] is True
    assert retained["document_id"] == "nevertwice-experience-hist-1"
    assert len(client.bank_calls) == 1
    assert len(client.retain_calls) == 1
    call = client.retain_calls[0]
    assert call["bank_id"] == "test-bank"
    assert call["update_mode"] == "replace"
    assert "live-secret-value" not in call["content"]
    assert "[REDACTED]" in call["content"]
    assert call["metadata"]["incident_id"] == "hist-1"
    assert all(isinstance(value, str) for value in call["metadata"].values())
    assert "nevertwice:experience" in call["tags"]
    assert recalled["experiences"][0].experience.incident_id == "hist-1"
    assert recalled["experiences"][0].memory_fact_ids == ["fact-1"]
    assert recalled["memories"][0].document_id == "nevertwice-experience-hist-1"
    assert recalled["memories"][0].scores["final"] == 0.88


def test_hindsight_service_reflect_returns_structured_payload_and_based_on_memories() -> None:
    client = FakeHindsightClient(experience=sample_experience())
    service = HindsightService(make_test_settings(), client=client)
    result = asyncio.run(service.reflect("What lesson?", budget="high", context="prod OOM"))
    assert result["text"] == "Inferred lesson from reflection."
    assert result["structured_output"] == {"lesson": "Verify TTLs"}
    assert result["based_on_memories"][0].incident_id == "hist-1"
    assert result["usage"] == {"input_tokens": 10, "output_tokens": 5, "total_tokens": 15}
    assert client.reflect_calls[0]["budget"] == "high"
    assert client.reflect_calls[0]["include_facts"] is True


@pytest.mark.parametrize(
    ("error", "expected_code", "expected_status", "retryable"),
    [
        (type("RequestTimeoutError", (Exception,), {})("timed out"), "HINDSIGHT_TIMEOUT", 504, True),
        (type("AuthError", (Exception,), {"status": 401})("bad key"), "HINDSIGHT_AUTH_FAILED", 502, False),
        (type("UnavailableError", (Exception,), {"status": 503})("busy"), "HINDSIGHT_UNAVAILABLE", 503, True),
        (type("RateError", (Exception,), {"status": 429})("slow down"), "HINDSIGHT_UNAVAILABLE", 503, True),
        (type("ServerError", (Exception,), {"status": 500})("broken"), "HINDSIGHT_UPSTREAM_ERROR", 502, True),
    ],
)
def test_hindsight_service_maps_errors(error: Exception, expected_code: str, expected_status: int, retryable: bool) -> None:
    client = FakeHindsightClient(experience=sample_experience(), recall_error=error)
    service = HindsightService(make_test_settings(), client=client)
    with pytest.raises(HindsightError) as exc_info:
        asyncio.run(service.recall("Redis OOM"))
    exc = exc_info.value
    assert exc.code == expected_code
    assert exc.status_code == expected_status
    assert exc.retryable is retryable
    assert "gsk_" not in exc.message


def test_hindsight_service_unconfigured_fails_visibly_without_network() -> None:
    settings = Settings(
        app_env="test",
        allow_mocks=True,
        hindsight_api_key=None,
        hindsight_api_url="https://api.hindsight.ai",
    )
    service = HindsightService(settings)
    with pytest.raises(HindsightError) as exc_info:
        asyncio.run(service.recall("Redis OOM"))
    assert exc_info.value.code == "HINDSIGHT_NOT_CONFIGURED"
    assert exc_info.value.status_code == 503
    assert exc_info.value.retryable is False
