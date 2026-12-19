from __future__ import annotations

import asyncio
import os
import uuid
from dataclasses import replace
from datetime import datetime, timezone

import pytest

from app.config import Settings
from app.schemas import (
    FeedbackStatus,
    HistoricalExperience,
    IncidentCreate,
    RemediationAttempt,
)
from app.services.hindsight_service import HindsightService
from app.services.llm_service import LLMService
from tests.fakes import redis_incident_payload

pytestmark = pytest.mark.skipif(
    os.getenv("RUN_LIVE_INTEGRATION") != "1",
    reason="Set RUN_LIVE_INTEGRATION=1 and provide GROQ_API_KEY/HINDSIGHT_API_KEY to run live tests.",
)


def test_live_hindsight_retain_recall_reflect_roundtrip() -> None:
    base_settings = Settings.from_env()
    if not base_settings.hindsight_configured:
        pytest.skip("Hindsight credentials are not configured (HINDSIGHT_API_URL/HINDSIGHT_API_KEY).")
    bank_id = os.getenv(
        "HINDSIGHT_TEST_BANK_ID", f"{base_settings.hindsight_bank_id}-integration-test"
    )
    settings = replace(base_settings, hindsight_bank_id=bank_id)
    marker = f"live-{uuid.uuid4().hex[:12]}"
    experience = HistoricalExperience(
        incident_id=marker,
        timestamp=datetime.now(timezone.utc),
        service="live-integration-service",
        environment="staging",
        error_symptoms=["OOM command not allowed when used memory > maxmemory"],
        logs=["synthetic live integration marker"],
        infrastructure_config={"cache_mode": "standalone"},
        software_versions={"redis": "7.2.1"},
        root_cause="Live integration test session keys lacked TTL.",
        attempted_remediation=[
            RemediationAttempt(
                action="Restart Redis pods",
                outcome=FeedbackStatus.failed,
                notes="Live integration test restart did not stop OOM.",
                side_effects=["active sessions dropped"],
            )
        ],
        remediation_outcome="resolved",
        side_effects=["active sessions dropped"],
        verified_resolution="Enabled volatile-lru and TTLs.",
        lessons_learned=f"Live integration lesson {marker}: verify TTLs before restart.",
        prerequisites=["session keys have TTLs"],
        synthetic=True,
        verified=True,
        source="synthetic_seed",
    )

    async def run_roundtrip() -> None:
        service = HindsightService(settings)
        try:
            retained = await service.retain_experience(
                experience, document_id=f"nevertwice-live-{marker}", update_mode="replace"
            )
            assert retained["success"] is True
            outcome = None
            for _ in range(8):
                outcome = await service.recall(
                    f"Live integration test {marker} Redis OOM session TTL restart Redis pods"
                )
                if outcome.memories or outcome.experiences:
                    break
                await asyncio.sleep(2)
            assert outcome is not None
            assert outcome.memories or outcome.experiences
            reflected = await service.reflect(
                f"Live integration test {marker}: what lesson applies to Redis OOM and session TTLs?"
            )
            assert reflected["text"].strip()
        finally:
            client = getattr(service, "_client", None)
            close = getattr(client, "aclose", None)
            if callable(close):
                await close()

    asyncio.run(run_roundtrip())


def test_live_groq_generates_valid_structured_analysis() -> None:
    settings = Settings.from_env()
    if not settings.groq_configured:
        pytest.skip("Groq credentials are not configured (GROQ_API_KEY).")
    incident = IncidentCreate.model_validate(redis_incident_payload())

    async def run_baseline() -> None:
        service = LLMService(settings)
        draft = await service.generate_analysis(incident, baseline=True)
        assert draft.root_cause_hypotheses
        assert draft.summary.strip()
        for hypothesis in draft.root_cause_hypotheses:
            assert hypothesis.supporting_evidence
        for recommendation in draft.recommendations:
            assert recommendation.evidence

    asyncio.run(run_baseline())
