from __future__ import annotations

from fastapi.testclient import TestClient

from tests.fakes import redis_incident_payload


def test_evaluation_compare_runs_baseline_and_memory_aware_system(app_factory, redis_experiences) -> None:
    app, hindsight, llm = app_factory(experiences=redis_experiences)
    with TestClient(app) as client:
        incident = client.post("/api/incidents", json=redis_incident_payload()).json()
        request = {
            "incident_id": incident["id"],
            "include_reflection": False,
            "ground_truth": {
                "expected_root_cause": "Session keys without TTL share a noeviction cluster with cache keys.",
                "expected_root_cause_keywords": ["session", "ttl", "evict"],
                "expected_failed_actions": ["Restart Redis pods"],
                "expected_contradiction": True,
                "expected_context_mismatch": True,
                "relevant_incident_ids": ["syn-redis-eviction-002", "syn-redis-eviction-001"],
                "notes": "Held-out test ground truth.",
            },
        }
        response = client.post("/api/evaluation/compare", json=request)
        assert response.status_code == 201, response.text
        result = response.json()
        assert result["incident_id"] == incident["id"]
        assert result["model"] == "fake-model"
        assert result["baseline"]["system"] == "stateless_baseline"
        assert result["baseline"]["retrieved_experience_ids"] == []
        assert result["baseline"]["risk_assessment"] is None
        assert result["nevertwice"]["system"] == "nevertwice"
        assert result["nevertwice"]["retrieved_experience_ids"] == [
            "syn-redis-eviction-001",
            "syn-redis-eviction-002",
            "syn-redis-eviction-003",
        ]
        assert result["nevertwice_analysis_id"].startswith("ana_")
        assert result["nevertwice"]["risk_assessment"]["level"] == "CRITICAL"
        assert result["nevertwice"]["recommendations"][0]["historically_failed"] is True
        assert result["baseline"]["recommendations"][0]["historically_failed"] is False

        metrics = result["metrics"]
        baseline = metrics["baseline"]
        nevertwice = metrics["nevertwice"]
        assert baseline["root_cause_identification"]["value"] == 1.0
        assert nevertwice["root_cause_identification"]["value"] == 1.0
        assert baseline["repeated_failed_fix_rate"]["value"] == 1.0
        assert nevertwice["repeated_failed_fix_rate"]["value"] == 0.0
        assert baseline["contextual_recommendation_appropriateness"]["value"] == 0.0
        assert nevertwice["contextual_recommendation_appropriateness"]["value"] == 1.0
        assert baseline["historical_evidence_relevance"]["value"] == 0.0
        assert nevertwice["historical_evidence_relevance"]["value"] == 0.8
        assert baseline["contradiction_detection"]["value"] == 0.0
        assert nevertwice["contradiction_detection"]["value"] == 1.0

        deltas = metrics["deltas"]
        assert deltas["root_cause_identification"] == 0.0
        assert deltas["repeated_failed_fix_rate"] == -1.0
        assert deltas["contextual_recommendation_appropriateness"] == 1.0
        assert deltas["historical_evidence_relevance"] == 0.8
        assert deltas["contradiction_detection"] == 1.0
        assert baseline["repeated_failed_fix_rate"]["higher_is_better"] is False

        manual = metrics["manual_assessment"]
        assert manual
        assert all(item["status"] == "manual_assessment_required" for item in manual)
        assert all(item["method"] == "manual_assessment" for item in manual)
        assert all(item["value"] is None for item in manual)
        assert "root_cause_identification" in metrics["metric_definitions"]
        assert result["notes"]

        listing = client.get("/api/evaluation/results").json()
        assert listing["count"] == 1
        assert listing["items"][0]["id"] == result["id"]

        detail = client.get(f"/api/incidents/{incident['id']}").json()
        assert len(detail["analyses"]) == 1
        assert detail["analyses"][0]["id"] == result["nevertwice_analysis_id"]

    assert len(hindsight.recall_calls) == 1
    assert len(llm.calls) == 2
    assert llm.calls[0]["baseline"] is True
    assert llm.calls[0]["experience_ids"] == []
    assert llm.calls[0]["reflection_text"] is None
    assert llm.calls[1]["baseline"] is False
    assert len(llm.calls[1]["experience_ids"]) == 3


def test_evaluation_compare_accepts_inline_incident_and_marks_missing_metrics(app_factory) -> None:
    app, _, _ = app_factory()
    with TestClient(app) as client:
        response = client.post(
            "/api/evaluation/compare",
            json={
                "incident": redis_incident_payload(),
                "ground_truth": {
                    "expected_root_cause": "Session keys without TTL",
                    "expected_root_cause_keywords": ["session", "ttl"],
                    "relevant_incident_ids": ["unavailable-incident"],
                },
            },
        )
        assert response.status_code == 201, response.text
        result = response.json()
        assert result["incident_id"].startswith("inc_")
        assert any("new incident record was persisted" in note for note in result["notes"])
        metrics = result["metrics"]
        assert metrics["baseline"]["repeated_failed_fix_rate"]["status"] == "not_computed"
        assert metrics["baseline"]["repeated_failed_fix_rate"]["value"] is None
        assert metrics["nevertwice"]["contradiction_detection"]["status"] == "not_computed"
        assert metrics["baseline"]["contradiction_detection"]["value"] is None
        assert metrics["deltas"]["repeated_failed_fix_rate"] is None
        incidents = client.get("/api/incidents").json()
        assert incidents["count"] == 1
        assert incidents["items"][0]["id"] == result["incident_id"]
