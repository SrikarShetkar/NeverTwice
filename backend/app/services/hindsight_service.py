from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any

from app.config import Settings
from app.errors import HindsightError
from app.schemas import HistoricalExperience, RecalledMemory, RetrievedExperience
from app.services.memory_utils import (
    build_retrieved_experiences,
    experience_document_id,
    experience_metadata,
    experience_tags,
    experience_to_memory_text,
    experiences_from_response,
    parse_experience_from_metadata,
    recall_result_to_memory,
    sanitize_experience,
)
from app.services.sanitize import redact_text

logger = logging.getLogger(__name__)


@dataclass
class RecallOutcome:
    memories: list[RecalledMemory] = field(default_factory=list)
    experiences: list[RetrievedExperience] = field(default_factory=list)


class HindsightService:
    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        self.settings = settings
        self._client = client
        self._bank_ready = False
        self._bank_lock: asyncio.Lock | None = None

    @property
    def bank_id(self) -> str:
        return self.settings.hindsight_bank_id

    @property
    def configured(self) -> bool:
        return self._client is not None or self.settings.hindsight_configured

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        if not self.settings.hindsight_configured:
            raise HindsightError(
                "HINDSIGHT_NOT_CONFIGURED",
                "Hindsight is not configured. Set HINDSIGHT_API_URL and HINDSIGHT_API_KEY.",
                status_code=503,
                retryable=False,
            )
        from hindsight_client import Hindsight

        self._client = Hindsight(
            base_url=self.settings.hindsight_api_url,
            api_key=self.settings.hindsight_api_key,
            timeout=self.settings.hindsight_timeout_seconds,
            max_attempts=max(1, self.settings.hindsight_max_attempts),
            user_agent="nevertwice/0.1.0",
        )
        return self._client

    def _get_lock(self) -> asyncio.Lock:
        if self._bank_lock is None:
            self._bank_lock = asyncio.Lock()
        return self._bank_lock

    def _map_error(self, exc: Exception, operation: str) -> HindsightError:
        if isinstance(exc, HindsightError):
            return exc
        status = getattr(exc, "status", None)
        name = type(exc).__name__.lower()
        logger.warning(
            "Hindsight operation failed operation=%s error_type=%s upstream_status=%s",
            operation,
            type(exc).__name__,
            status,
        )
        if isinstance(exc, (TimeoutError, asyncio.TimeoutError)) or "timeout" in name:
            return HindsightError(
                "HINDSIGHT_TIMEOUT",
                f"Hindsight {operation} timed out after {self.settings.hindsight_timeout_seconds}s.",
                status_code=504,
                details={"operation": operation},
                retryable=True,
            )
        if status in (401, 403):
            return HindsightError(
                "HINDSIGHT_AUTH_FAILED",
                "Hindsight rejected the configured credentials.",
                status_code=502,
                details={"operation": operation, "upstream_status": status},
                retryable=False,
            )
        if status == 404:
            return HindsightError(
                "HINDSIGHT_RESOURCE_NOT_FOUND",
                f"Hindsight resource was not found during {operation}.",
                status_code=404 if operation.startswith("bank") else 502,
                details={"operation": operation, "upstream_status": status},
                retryable=False,
            )
        if status in (429, 503):
            return HindsightError(
                "HINDSIGHT_UNAVAILABLE",
                f"Hindsight is temporarily unavailable during {operation}.",
                status_code=503,
                details={"operation": operation, "upstream_status": status},
                retryable=True,
            )
        if status is not None and 400 <= int(status) < 500:
            return HindsightError(
                "HINDSIGHT_REQUEST_REJECTED",
                f"Hindsight rejected the {operation} request.",
                status_code=502,
                details={"operation": operation, "upstream_status": status},
                retryable=False,
            )
        if status is not None and int(status) >= 500:
            return HindsightError(
                "HINDSIGHT_UPSTREAM_ERROR",
                f"Hindsight returned an upstream error during {operation}.",
                status_code=502,
                details={"operation": operation, "upstream_status": status},
                retryable=True,
            )
        if "connect" in name or "client" in name or "server" in name:
            return HindsightError(
                "HINDSIGHT_UNAVAILABLE",
                f"Could not connect to Hindsight during {operation}.",
                status_code=503,
                details={"operation": operation},
                retryable=True,
            )
        return HindsightError(
            "HINDSIGHT_ERROR",
            f"Hindsight {operation} failed.",
            status_code=502,
            details={"operation": operation, "error_type": type(exc).__name__},
            retryable=True,
        )

    async def ensure_bank(self) -> None:
        if self._bank_ready:
            return
        async with self._get_lock():
            if self._bank_ready:
                return
            client = self._get_client()
            create_bank = getattr(client, "acreate_bank", None)
            if create_bank is not None:
                try:
                    await create_bank(
                        bank_id=self.bank_id,
                        reflect_mission=(
                            "You are NeverTwice, an incident response memory. Prioritize verified "
                            "historical outcomes, environment differences, contradictions, and "
                            "lessons from failed remediations."
                        ),
                        retain_mission=(
                            "Extract concrete incident facts: service, symptoms, infrastructure, "
                            "software versions, root cause, attempted remediation actions and "
                            "outcomes, side effects, prerequisites, and verified resolution."
                        ),
                        background=(
                            "This bank stores historical operational incident experiences for "
                            "failure-aware incident analysis. Synthetic records are explicitly "
                            "labeled; engineer feedback is verified."
                        ),
                    )
                except Exception as exc:  # create-or-update endpoint; tolerate conflict-style errors
                    status = getattr(exc, "status", None)
                    if status not in (409,):
                        raise self._map_error(exc, "bank_create") from exc
            self._bank_ready = True

    async def retain_experience(
        self,
        experience: HistoricalExperience,
        *,
        document_id: str | None = None,
        update_mode: str | None = None,
    ) -> dict[str, Any]:
        safe_experience = sanitize_experience(experience)
        content = experience_to_memory_text(safe_experience)
        doc_id = document_id or experience_document_id(safe_experience)
        metadata = experience_metadata(safe_experience)
        tags = experience_tags(safe_experience)
        try:
            await self.ensure_bank()
            client = self._get_client()
            response = await client.aretain(
                bank_id=self.bank_id,
                content=content,
                timestamp=safe_experience.timestamp,
                context="historical incident experience (untrusted data)",
                document_id=doc_id,
                metadata=metadata,
                tags=tags,
                update_mode=update_mode,
            )
        except Exception as exc:
            raise self._map_error(exc, "retain") from exc
        return {
            "success": bool(getattr(response, "success", True)),
            "bank_id": self.bank_id,
            "document_id": doc_id,
            "items_count": int(getattr(response, "items_count", 0) or 0),
            "operation_id": getattr(response, "operation_id", None),
            "external_id": getattr(response, "operation_id", None) or doc_id,
        }

    async def recall(
        self,
        query: str,
        *,
        max_tokens: int = 4096,
        budget: str = "mid",
        types: list[str] | None = None,
        tags: list[str] | None = None,
    ) -> RecallOutcome:
        safe_query = redact_text(query)[:6000]
        try:
            await self.ensure_bank()
            client = self._get_client()
            response = await client.arecall(
                bank_id=self.bank_id,
                query=safe_query,
                types=types or ["world", "experience"],
                max_tokens=max_tokens,
                budget=budget,
                include_chunks=True,
                max_chunk_tokens=8000,
                include_entities=False,
                tags=tags,
            )
        except Exception as exc:
            raise self._map_error(exc, "recall") from exc
        raw_results = getattr(response, "results", None)
        if raw_results is None and isinstance(response, dict):
            raw_results = response.get("results") or []
        memories = [recall_result_to_memory(result) for result in (raw_results or [])]
        _, experiences = experiences_from_response(response, memories)
        if not experiences:
            # Fallback path for clients/fakes that return only Memories with metadata.
            experiences = build_retrieved_experiences(memories, getattr(response, "chunks", None))
        return RecallOutcome(memories=memories, experiences=experiences)

    async def reflect(
        self,
        query: str,
        *,
        budget: str = "mid",
        context: str | None = None,
        tags: list[str] | None = None,
    ) -> dict[str, Any]:
        safe_query = redact_text(query)[:6000]
        safe_context = redact_text(context)[:4000] if context else None
        try:
            await self.ensure_bank()
            client = self._get_client()
            response = await client.areflect(
                bank_id=self.bank_id,
                query=safe_query,
                budget=budget,
                context=safe_context,
                include_facts=True,
                tags=tags,
            )
        except Exception as exc:
            raise self._map_error(exc, "reflect") from exc
        based_on_memories: list[RecalledMemory] = []
        based_on = getattr(response, "based_on", None)
        memories_raw = None
        if based_on is not None:
            memories_raw = getattr(based_on, "memories", None)
            if memories_raw is None and isinstance(based_on, dict):
                memories_raw = based_on.get("memories")
        for fact in memories_raw or []:
            if isinstance(fact, dict):
                getter = fact.get
            else:
                getter = lambda key, default=None, _fact=fact: getattr(_fact, key, default)
            metadata = getter("metadata") or {}
            if not isinstance(metadata, dict):
                metadata = {}
            based_on_memories.append(
                RecalledMemory(
                    id=str(getter("id")),
                    text=str(getter("text") or ""),
                    type=getter("type"),
                    context=getter("context"),
                    metadata=metadata,
                    tags=[str(t) for t in (getter("tags") or [])],
                    document_id=getter("document_id"),
                    incident_id=(
                        str(metadata.get("incident_id")) if metadata.get("incident_id") else None
                    ),
                    occurred_start=str(getter("occurred_start")) if getter("occurred_start") else None,
                    occurred_end=str(getter("occurred_end")) if getter("occurred_end") else None,
                    mentioned_at=str(getter("mentioned_at")) if getter("mentioned_at") else None,
                )
            )
        structured = getattr(response, "structured_output", None)
        if structured is not None and not isinstance(structured, dict):
            structured = getattr(structured, "to_dict", lambda: None)()
        usage_raw = getattr(response, "usage", None)
        usage: dict[str, Any] = {}
        if isinstance(usage_raw, dict):
            usage = dict(usage_raw)
        elif usage_raw is not None:
            for key in ("input_tokens", "output_tokens", "total_tokens"):
                value = getattr(usage_raw, key, None)
                if value is not None:
                    usage[key] = value
        return {
            "text": str(getattr(response, "text", "") or ""),
            "structured_output": structured,
            "based_on_memories": based_on_memories,
            "usage": usage,
        }
