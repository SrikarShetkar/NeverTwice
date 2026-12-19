from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.config import Settings
from app.errors import HindsightError, LLMError
from app.main import create_app
from app.schemas import HistoricalExperience
from app.services.hindsight_service import HindsightService
from tests.fakes import (
    FakeHindsightService,
    FakeLLMService,
    feedback_payload,
    redis_incident_payload,
)


def create_incident(client: TestClient, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    response = client.post("/api/incidents", json=payload or redis_incident_payload())
    assert response.status_code == 201, response.text
    return response.json()


def test_health_reports_configuration_and_database_status(tmp_path) -> None:
    settings = Settings(
        app_env="production",
        database_path=str(tmp_path / "health.db"),
        groq_api_key=None,
        hindsight_api_key=None,
    )
    app = create_app(settings=settings)
    with TestClient(app) as client:
        response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["app"] == "NeverTwice"
    assert body["database"] == "ok"
    assert body["hindsight_configured"] is False
    assert body["groq_configured"] is False
    assert body["hindsight_bank_id"] == "nevertwice-incidents"
    assert body["mocks_allowed"] is False


def test_health_reports_injected_services_and_mocks_flag(app_factory) -> None:
    app, _, _ = app_factory()
    with TestClient(app) as client:
        body = client.get("/health").json()
    assert body["hindsight_configured"] is True
    assert body["groq_configured"] is True
    assert body["mocks_allowed"] is True
    assert body["hindsight_bank_id"] == "test-bank"


def test_access_password_gates_api_and_uses_http_only_session(app_factory) -> None:
    app, _, _ = app_factory(
        settings_overrides={
            "api_access_password": "test-access-password",
            "api_session_secret": "test-session-secret-with-at-least-32-characters",
        }
    )
    with TestClient(app) as client:
        status = client.get("/api/auth/session")
        assert status.status_code == 200
        assert status.json() == {"required": True, "authenticated": False}

        blocked = client.get("/api/incidents")
        assert blocked.status_code == 401
        assert blocked.json()["error"]["code"] == "ACCESS_REQUIRED"

        rejected = client.post(
            "/api/auth/session", json={"password": "incorrect-password"}
        )
        assert rejected.status_code == 401

        accepted = client.post(
            "/api/auth/session", json={"password": "test-access-password"}
        )
        assert accepted.status_code == 200
        assert accepted.json()["authenticated"] is True
        assert client.cookies.get("nevertwice_access")
        assert client.get("/api/incidents").status_code == 200


def test_create_list_get_incident_and_validation_error_is_safe(app_factory) -> None:
    app, _, _ = app_factory()
    with TestClient(app) as client:
        created = create_incident(client)
        assert created["id"].startswith("inc_")
        assert created["status"] == "new"
        assert created["service"] == "payments-cache"

        listing = client.get("/api/incidents")
        assert listing.status_code == 200
        body = listing.json()
        assert body["count"] == 1
        assert body["items"][0]["id"] == created["id"]

        detail = client.get(f"/api/incidents/{created['id']}")
        assert detail.status_code == 200
        assert detail.json()["incident"]["id"] == created["id"]
        assert detail.json()["analyses"] == []
        assert detail.json()["feedback"] == []
        assert detail.json()["remediation_attempts"] == []

        invalid = redis_incident_payload()
        invalid["error_symptoms"] = []
        invalid["logs"] = ["password=should-not-echo-this"]
        response = client.post("/api/incidents", json=invalid)
        assert response.status_code == 422
        error = response.json()["error"]
        assert error["code"] == "VALIDATION_ERROR"
        assert error["retryable"] is False
        assert isinstance(error["details"], list)
        assert "should-not-echo-this" not in response.text


def test_get_missing_incident_returns_structured_404(app_factory) -> None:
    app, _, _ = app_factory()
    with TestClient(app) as client:
        for method, path in [
            ("get", "/api/incidents/inc_missing"),
            ("post", "/api/incidents/inc_missing/analyze"),
            ("post", "/api/incidents/inc_missing/risk-check"),
        ]:
            response = getattr(client, method)(path)
            assert response.status_code == 404
            error = response.json()["error"]
            assert error["code"] == "NOT_FOUND"
            assert error["retryable"] is False
        feedback_response = client.post(
            "/api/incidents/inc_missing/feedback", json=feedback_payload()
        )
        assert feedback_response.status_code == 404
        assert feedback_response.json()["error"]["code"] == "NOT_FOUND"


def test_analyze_incident_with_memory_reflection_and_risk_flags(app_factory, redis_experiences) -> None:
    app, hindsight, llm = app_factory(experiences=redis_experiences)
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(
            f"/api/incidents/{incident['id']}/analyze",
            json={"include_reflection": True, "reflect_budget": "high"},
        )
        assert response.status_code == 200, response.text
        analysis = response.json()
        assert analysis["incident_id"] == incident["id"]
        assert analysis["model"] == "fake-model"
        assert analysis["memory"]["backend"] == "hindsight"
        assert analysis["memory"]["bank_id"] == "test-bank"
        assert analysis["memory"]["retrieved_memories"] == 3
        assert analysis["memory"]["relevant_experiences"] == 3
        assert analysis["memory"]["reflection_included"] is True
        assert analysis["memory"]["recall_operation_id"].startswith("mem_")
        assert len(analysis["historical_experiences_used"]) == 3
        assert analysis["reflection"] is not None
        assert analysis["reflection"]["memory_kind"] == "inferred_reflection"
        assert "not verified historical facts" in analysis["reflection"]["disclaimer"]
        assert analysis["reflection"]["operation_id"].startswith("mem_")

        recommendation = analysis["recommendations"][0]
        assert recommendation["action"] == "Restart Redis pods"
        assert recommendation["historically_failed"] is True
        assert recommendation["historical_status"] == "failed"
        assert recommendation["risk_level"] == "CRITICAL"
        assert recommendation["cautions"]
        evidence = recommendation["evidence"][0]
        assert evidence["source"] == "historical_evidence"
        assert evidence["incident_id"] == "syn-redis-eviction-001"
        assert analysis["risky_actions"]
        assert any(action["is_proposed"] for action in analysis["risky_actions"])
        assert any(
            finding["category"] == "conflicting_outcomes"
            for finding in analysis["risk_assessment"]["findings"]
        )
        assert analysis["contradictions"]
        assert analysis["risk_assessment"]["level"] == "CRITICAL"
        assert analysis["provenance_warnings"] == []
        assert "advisory only" in analysis["advisory_notice"]

        detail = client.get(f"/api/incidents/{incident['id']}").json()
        assert detail["incident"]["status"] == "analyzed"
        assert len(detail["analyses"]) == 1
        assert detail["analyses"][0]["id"] == analysis["id"]

        history = client.get(f"/api/memory/history?incident_id={incident['id']}").json()
        assert history["count"] == 2
        operations = [item["operation"] for item in history["items"]]
        assert sorted(operations) == ["recall", "reflect"]
        assert all(item["status"] == "success" for item in history["items"])

    assert len(hindsight.recall_calls) == 1
    assert len(hindsight.reflect_calls) == 1
    assert hindsight.reflect_calls[0]["budget"] == "high"
    assert len(llm.calls) == 1
    assert llm.calls[0]["baseline"] is False
    assert "Inferred lesson" in llm.calls[0]["reflection_text"]


def test_analysis_downgrades_unsupported_historical_citation(app_factory, redis_experiences) -> None:
    app, _, _ = app_factory(
        experiences=redis_experiences,
        llm=FakeLLMService(ghost_citation=True),
    )
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(f"/api/incidents/{incident['id']}/analyze")
        assert response.status_code == 200
        analysis = response.json()
        warnings = " ".join(analysis["provenance_warnings"])
        assert "syn-ghost-999" in warnings
        assert "downgraded to ai_inference" in warnings
        hypothesis_evidence = analysis["root_cause_hypotheses"][0]["supporting_evidence"]
        assert any(item["source"] == "historical_evidence" for item in hypothesis_evidence)
        ghost_items = [
            item for item in hypothesis_evidence if "Invented historical" in item["description"]
        ]
        assert ghost_items
        assert ghost_items[0]["source"] == "ai_inference"
        assert ghost_items[0]["incident_id"] is None
        assert ghost_items[0]["memory_fact_id"] is None


def test_analyze_surfaces_hindsight_failure_and_records_failed_operation(app_factory) -> None:
    failure = HindsightError(
        "HINDSIGHT_UNAVAILABLE",
        "Hindsight is temporarily unavailable during recall.",
        status_code=503,
        retryable=True,
    )
    app, _, llm = app_factory(hindsight=FakeHindsightService(fail_recall=failure))
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(f"/api/incidents/{incident['id']}/analyze")
        assert response.status_code == 503
        error = response.json()["error"]
        assert error["code"] == "HINDSIGHT_UNAVAILABLE"
        assert error["retryable"] is True
        assert "temporarily unavailable" in error["message"]
        assert client.get(f"/api/incidents/{incident['id']}").json()["incident"]["status"] == "new"
        history = client.get("/api/memory/history").json()
        assert history["count"] == 1
        assert history["items"][0]["operation"] == "recall"
        assert history["items"][0]["status"] == "failed"
        assert history["items"][0]["error"].startswith("HINDSIGHT_UNAVAILABLE:")
    assert llm.calls == []


def test_analyze_surfaces_llm_failure_with_structured_error(app_factory, redis_experiences) -> None:
    failure = LLMError(
        "LLM_INVALID_RESPONSE",
        "The LLM returned an invalid structured analysis after bounded retries.",
        status_code=502,
        retryable=True,
    )
    app, _, _ = app_factory(
        experiences=redis_experiences, llm=FakeLLMService(fail=failure)
    )
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(f"/api/incidents/{incident['id']}/analyze")
        assert response.status_code == 502
        error = response.json()["error"]
        assert error["code"] == "LLM_INVALID_RESPONSE"
        assert error["retryable"] is True
        assert client.get(f"/api/incidents/{incident['id']}").json()["incident"]["status"] == "new"
        history = client.get("/api/memory/history").json()
        assert history["items"][0]["operation"] == "recall"
        assert history["items"][0]["status"] == "success"


def test_analyze_with_unconfigured_hindsight_fails_visibly_without_network(tmp_path) -> None:
    settings = Settings(
        app_env="test",
        allow_mocks=True,
        database_path=str(tmp_path / "unconfigured.db"),
        hindsight_api_key=None,
        hindsight_api_url="https://api.hindsight.ai",
        groq_api_key=None,
    )
    app = create_app(
        settings=settings,
        hindsight_service=HindsightService(settings),
        llm_service=FakeLLMService(),
    )
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(f"/api/incidents/{incident['id']}/analyze")
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "HINDSIGHT_NOT_CONFIGURED"
        history = client.get("/api/memory/history").json()
        assert history["items"][0]["status"] == "failed"
        assert history["items"][0]["error"].startswith("HINDSIGHT_NOT_CONFIGURED:")


def test_reflection_failure_is_visible_warning_not_fabricated_success(app_factory, redis_experiences) -> None:
    hindsight = FakeHindsightService(
        experiences=redis_experiences,
        fail_reflect=HindsightError(
            "HINDSIGHT_TIMEOUT",
            "Hindsight reflect timed out after 30.0s.",
            status_code=504,
            retryable=True,
        ),
    )
    app, _, _ = app_factory(hindsight=hindsight)
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(
            f"/api/incidents/{incident['id']}/analyze", json={"include_reflection": True}
        )
        assert response.status_code == 200
        analysis = response.json()
        assert analysis["reflection"] is None
        assert analysis["memory"]["reflection_included"] is False
        warnings = " ".join(analysis["provenance_warnings"])
        assert "Hindsight reflection failed (HINDSIGHT_TIMEOUT)" in warnings
        assert "not fabricated" in warnings
        history = client.get(f"/api/memory/history?incident_id={incident['id']}").json()
        statuses = {item["operation"]: item["status"] for item in history["items"]}
        assert statuses == {"recall": "success", "reflect": "failed"}


def test_feedback_persists_locally_when_hindsight_retain_fails(app_factory) -> None:
    hindsight = FakeHindsightService(
        fail_retain=HindsightError(
            "HINDSIGHT_AUTH_FAILED",
            "Hindsight rejected the configured credentials.",
            status_code=502,
            retryable=False,
        )
    )
    app, _, _ = app_factory(hindsight=hindsight)
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(
            f"/api/incidents/{incident['id']}/feedback", json=feedback_payload()
        )
        assert response.status_code == 201
        body = response.json()
        assert body["feedback"]["memory_synced"] is False
        assert body["feedback"]["memory_document_id"] is None
        assert body["memory_sync"]["status"] == "failed"
        assert body["memory_sync"]["document_id"] is None
        assert body["memory_sync"]["memory_operation_id"].startswith("mem_")
        assert "HINDSIGHT_AUTH_FAILED" in body["memory_sync"]["error"]
        assert "saved locally" in body["memory_sync"]["error"]

        detail = client.get(f"/api/incidents/{incident['id']}").json()
        assert detail["incident"]["status"] == "feedback_recorded"
        assert len(detail["feedback"]) == 1
        assert detail["feedback"][0]["memory_synced"] is False
        assert len(detail["remediation_attempts"]) == 1
        assert detail["remediation_attempts"][0]["action"] == "Restart Redis pods"
        assert detail["remediation_attempts"][0]["outcome"] == "failed"

        history = client.get("/api/memory/history?operation=retain").json()
        assert history["count"] == 1
        assert history["items"][0]["status"] == "failed"
        assert history["items"][0]["incident_id"] == incident["id"]
    assert len(hindsight.retain_calls) == 1


def test_feedback_success_syncs_verified_experience_to_hindsight(app_factory) -> None:
    app, hindsight, _ = app_factory()
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(
            f"/api/incidents/{incident['id']}/feedback", json=feedback_payload()
        )
        assert response.status_code == 201
        body = response.json()
        assert body["memory_sync"]["status"] == "synced"
        document_id = body["memory_sync"]["document_id"]
        assert document_id.startswith("nevertwice-feedback-fb_")
        assert body["feedback"]["memory_synced"] is True
        assert body["feedback"]["memory_document_id"] == document_id
        assert body["feedback"]["engineer_verified"] is True

        detail = client.get(f"/api/incidents/{incident['id']}").json()
        assert detail["feedback"][0]["memory_synced"] is True
        assert detail["feedback"][0]["memory_document_id"] == document_id
        assert detail["remediation_attempts"][0]["feedback_id"] == body["feedback"]["id"]

        history = client.get("/api/memory/history?operation=retain").json()
        assert history["count"] == 1
        assert history["items"][0]["status"] == "success"
        assert history["items"][0]["external_id"] == document_id

    assert len(hindsight.retain_calls) == 1
    call = hindsight.retain_calls[0]
    assert call["document_id"] == document_id
    experience: HistoricalExperience = call["experience"]
    assert experience.source == "engineer_feedback"
    assert experience.synthetic is False
    assert experience.verified is True
    assert experience.incident_id == incident["id"]
    assert experience.root_cause == "Session keys without TTL shared a Redis cluster with cache keys."
    assert experience.attempted_remediation[0].outcome.value == "failed"


def test_synthetic_demo_feedback_is_not_marked_as_engineer_verified(app_factory) -> None:
    app, hindsight, _ = app_factory()
    payload = feedback_payload()
    payload["synthetic"] = True
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(
            f"/api/incidents/{incident['id']}/feedback", json=payload
        )
        assert response.status_code == 201
        body = response.json()
        assert body["feedback"]["synthetic"] is True
        assert body["feedback"]["engineer_verified"] is False
        assert body["memory_sync"]["status"] == "synced"
        assert body["memory_sync"]["document_id"] == f"nevertwice-demo-{incident['id']}"

    experience: HistoricalExperience = hindsight.retain_calls[0]["experience"]
    assert experience.synthetic is True
    assert experience.verified is False
    assert experience.source == "synthetic_seed"
    assert hindsight.retain_calls[0]["update_mode"] == "replace"


def test_repeated_guided_demo_feedback_replaces_the_same_memory_document(app_factory) -> None:
    app, hindsight, _ = app_factory()
    payload = feedback_payload()
    payload.update({"synthetic": True, "demo_key": "guided_demo"})
    with TestClient(app) as client:
        for _ in range(2):
            incident = create_incident(client)
            response = client.post(
                f"/api/incidents/{incident['id']}/feedback", json=payload
            )
            assert response.status_code == 201
            body = response.json()
            assert body["feedback"]["engineer_verified"] is False
            assert body["memory_sync"]["status"] == "synced"
            assert body["memory_sync"]["document_id"] == "nevertwice-guided-demo-feedback"

    assert len(hindsight.retain_calls) == 2
    assert {call["document_id"] for call in hindsight.retain_calls} == {
        "nevertwice-guided-demo-feedback"
    }
    assert all(call["update_mode"] == "replace" for call in hindsight.retain_calls)


def test_risk_check_uses_memory_and_marks_proposed_dangerous_action(app_factory, redis_experiences) -> None:
    app, _, llm = app_factory(experiences=redis_experiences)
    with TestClient(app) as client:
        incident = create_incident(client)
        response = client.post(
            f"/api/incidents/{incident['id']}/risk-check",
            json={"proposed_actions": ["Restart Redis pods"]},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["incident_id"] == incident["id"]
        assert body["risk_assessment"]["level"] == "CRITICAL"
        assert body["proposed_actions"] == ["Restart Redis pods"]
        assert len(body["relevant_experiences"]) == 3
        assert body["operation_id"].startswith("mem_")
        dangerous = next(
            action for action in body["risk_assessment"]["dangerous_actions"]
            if action["action"] == "Restart Redis pods"
        )
        assert dangerous["is_proposed"] is True
        assert dangerous["risk_level"] == "CRITICAL"
        assert "advisory only" in body["advisory_notice"]
        history = client.get("/api/memory/history?operation=recall").json()
        assert history["count"] == 1
        assert history["items"][0]["status"] == "success"
    assert llm.calls == []


def test_memory_recall_reflect_history_and_validation(app_factory, redis_experiences) -> None:
    app, hindsight, _ = app_factory(experiences=redis_experiences)
    with TestClient(app) as client:
        recall = client.post(
            "/api/memory/recall",
            json={
                "query": "Redis OOM session eviction",
                "service": "payments-cache",
                "error_symptoms": ["OOM command not allowed when used memory > maxmemory"],
                "max_tokens": 2048,
                "budget": "low",
            },
        )
        assert recall.status_code == 200
        recalled = recall.json()
        assert recalled["count"] == 3
        assert len(recalled["results"]) == 3
        assert len(recalled["experiences"]) == 3
        assert recalled["bank_id"] == "test-bank"
        assert recalled["backend"] == "hindsight"
        assert recalled["operation_id"].startswith("mem_")
        assert recalled["results"][0]["incident_id"] == "syn-redis-eviction-001"
        assert "payments-cache" in recalled["query"]
        assert hindsight.recall_calls[0]["max_tokens"] == 2048
        assert hindsight.recall_calls[0]["budget"] == "low"

        reflect = client.post(
            "/api/memory/reflect",
            json={
                "query": "What lessons apply to Redis OOM?",
                "incident_id": "inc-123",
                "context": "production cache OOM",
                "budget": "mid",
            },
        )
        assert reflect.status_code == 200
        reflected = reflect.json()
        assert reflected["memory_kind"] == "inferred_reflection"
        assert "not verified historical facts" in reflected["disclaimer"]
        assert reflected["text"].startswith("Inferred lesson:")
        assert reflected["structured_output"]["lesson"] == "verify context before remediation"
        assert len(reflected["based_on_memories"]) == 3
        assert reflected["usage"]["total_tokens"] == 42
        assert reflected["operation_id"].startswith("mem_")

        history = client.get("/api/memory/history?limit=1&offset=0").json()
        assert history["count"] == 2
        assert len(history["items"]) == 1
        assert history["limit"] == 1
        history_reflect = client.get("/api/memory/history?operation=reflect").json()
        assert history_reflect["count"] == 1
        assert history_reflect["items"][0]["incident_id"] == "inc-123"

        invalid = client.post("/api/memory/recall", json={"query": " "})
        assert invalid.status_code == 422
        assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"


def test_memory_endpoint_failures_are_structured_and_audited(app_factory) -> None:
    failure = HindsightError(
        "HINDSIGHT_UNAVAILABLE",
        "Hindsight is temporarily unavailable during recall.",
        status_code=503,
        retryable=True,
    )
    app, _, _ = app_factory(hindsight=FakeHindsightService(fail_recall=failure))
    with TestClient(app) as client:
        response = client.post("/api/memory/recall", json={"query": "Redis OOM"})
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "HINDSIGHT_UNAVAILABLE"
        history = client.get("/api/memory/history").json()
        assert history["count"] == 1
        assert history["items"][0]["operation"] == "recall"
        assert history["items"][0]["status"] == "failed"
        assert history["items"][0]["incident_id"] is None
