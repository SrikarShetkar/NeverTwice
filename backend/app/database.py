from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from pydantic import BaseModel

from app.schemas import (
    AnalysisResponse,
    EvaluationResult,
    FeedbackRecord,
    IncidentRecord,
    MemoryOperationRecord,
    RemediationAttemptRecord,
)


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _dump(value: BaseModel | dict[str, Any]) -> str:
    payload = value.model_dump(mode="json") if isinstance(value, BaseModel) else value
    return json.dumps(payload, separators=(",", ":"), sort_keys=True)


class _PostgresConnection:
    def __init__(self, connection: Any) -> None:
        self._connection = connection

    def execute(self, query: str, parameters: tuple[Any, ...] | list[Any] = ()) -> Any:
        return self._connection.execute(query.replace("?", "%s"), parameters)


class Database:
    def __init__(self, path: str, require_ssl: bool = False) -> None:
        self.path = path
        self.is_postgres = path.startswith(("postgres://", "postgresql://"))
        self.require_ssl = require_ssl
        self._sqlite_uri = False
        self._memory_anchor: sqlite3.Connection | None = None
        if path == ":memory:":
            self.path = f"file:nevertwice-{uuid.uuid4().hex}?mode=memory&cache=shared"
            self._sqlite_uri = True
            self._memory_anchor = sqlite3.connect(self.path, uri=True)
        elif not self.is_postgres:
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    @contextmanager
    def connect(self) -> Iterator[Any]:
        if self.is_postgres:
            try:
                import psycopg
                from psycopg.rows import dict_row
            except ImportError as exc:
                raise RuntimeError(
                    "PostgreSQL support requires the psycopg[binary] dependency."
                ) from exc
            connection_options: dict[str, Any] = {
                "prepare_threshold": None,
                "row_factory": dict_row,
            }
            if self.require_ssl:
                connection_options["sslmode"] = "require"
            raw_connection = psycopg.connect(self.path, **connection_options)
            connection = _PostgresConnection(raw_connection)
        else:
            raw_connection = sqlite3.connect(
                self.path,
                timeout=15,
                uri=self._sqlite_uri,
            )
            raw_connection.row_factory = sqlite3.Row
            connection = raw_connection
        try:
            if not self.is_postgres:
                if not self._sqlite_uri:
                    connection.execute("PRAGMA journal_mode=WAL")
                connection.execute("PRAGMA foreign_keys=ON")
            yield connection
            raw_connection.commit()
        except Exception:
            raw_connection.rollback()
            raise
        finally:
            raw_connection.close()

    def init_schema(self) -> None:
        with self.connect() as conn:
            statements = """
                CREATE TABLE IF NOT EXISTS incidents (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    status TEXT NOT NULL,
                    service TEXT NOT NULL,
                    payload TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_incidents_created_at ON incidents(created_at DESC);

                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (incident_id) REFERENCES incidents(id)
                );
                CREATE INDEX IF NOT EXISTS idx_analyses_incident ON analyses(incident_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS feedback (
                    id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    service TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (incident_id) REFERENCES incidents(id)
                );
                CREATE INDEX IF NOT EXISTS idx_feedback_incident ON feedback(incident_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_feedback_service ON feedback(service, created_at DESC);

                CREATE TABLE IF NOT EXISTS remediation_attempts (
                    id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    feedback_id TEXT,
                    created_at TEXT NOT NULL,
                    action TEXT NOT NULL,
                    outcome TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (incident_id) REFERENCES incidents(id),
                    FOREIGN KEY (feedback_id) REFERENCES feedback(id)
                );
                CREATE INDEX IF NOT EXISTS idx_attempts_incident ON remediation_attempts(incident_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS memory_operations (
                    id TEXT PRIMARY KEY,
                    operation TEXT NOT NULL,
                    bank_id TEXT NOT NULL,
                    incident_id TEXT,
                    status TEXT NOT NULL,
                    request_summary TEXT NOT NULL DEFAULT '',
                    response_summary TEXT NOT NULL DEFAULT '',
                    error TEXT,
                    latency_ms INTEGER NOT NULL DEFAULT 0,
                    external_id TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_memory_ops_created ON memory_operations(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_memory_ops_incident ON memory_operations(incident_id);

                CREATE TABLE IF NOT EXISTS rate_limits (
                    bucket_key TEXT PRIMARY KEY,
                    window_start BIGINT NOT NULL,
                    hits INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS evaluation_runs (
                    id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (incident_id) REFERENCES incidents(id)
                );
                CREATE INDEX IF NOT EXISTS idx_eval_created ON evaluation_runs(created_at DESC);
                """
            for statement in statements.split(";"):
                if statement.strip():
                    conn.execute(statement)

    def ping(self) -> bool:
        try:
            with self.connect() as conn:
                conn.execute("SELECT 1").fetchone()
            return True
        except Exception:
            return False

    @property
    def backend(self) -> str:
        return "postgres" if self.is_postgres else "sqlite"

    def consume_rate_limit(self, key: str, window_start: int, limit: int) -> bool:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO rate_limits (bucket_key, window_start, hits)
                VALUES (?, ?, 1)
                ON CONFLICT(bucket_key) DO UPDATE SET
                    hits = CASE
                        WHEN rate_limits.window_start = excluded.window_start
                        THEN rate_limits.hits + 1
                        ELSE 1
                    END,
                    window_start = excluded.window_start
                """,
                (key, window_start),
            )
            row = conn.execute(
                "SELECT hits FROM rate_limits WHERE bucket_key = ?", (key,)
            ).fetchone()
        return int(row["hits"]) <= limit

    # Incidents
    def create_incident(self, incident: IncidentRecord) -> IncidentRecord:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO incidents (id, created_at, updated_at, status, service, payload)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    incident.id,
                    incident.created_at.isoformat(),
                    incident.updated_at.isoformat(),
                    incident.status,
                    incident.service,
                    _dump(incident),
                ),
            )
        return incident

    def get_incident(self, incident_id: str) -> IncidentRecord | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT payload FROM incidents WHERE id = ?", (incident_id,)
            ).fetchone()
        if not row:
            return None
        return IncidentRecord.model_validate_json(row["payload"])

    def list_incidents(self, limit: int = 50, offset: int = 0) -> tuple[list[IncidentRecord], int]:
        with self.connect() as conn:
            total = conn.execute("SELECT COUNT(*) AS count FROM incidents").fetchone()["count"]
            rows = conn.execute(
                "SELECT payload FROM incidents ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (limit, offset),
            ).fetchall()
        return [IncidentRecord.model_validate_json(row["payload"]) for row in rows], int(total)

    def update_incident_status(self, incident_id: str, status: str) -> None:
        now = _utcnow_iso()
        with self.connect() as conn:
            row = conn.execute("SELECT payload FROM incidents WHERE id = ?", (incident_id,)).fetchone()
            if not row:
                return
            payload = json.loads(row["payload"])
            payload["status"] = status
            payload["updated_at"] = now
            conn.execute(
                "UPDATE incidents SET status = ?, updated_at = ?, payload = ? WHERE id = ?",
                (status, now, json.dumps(payload), incident_id),
            )

    # Analyses
    def save_analysis(self, analysis: AnalysisResponse) -> AnalysisResponse:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO analyses (id, incident_id, created_at, payload)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    incident_id = excluded.incident_id,
                    created_at = excluded.created_at,
                    payload = excluded.payload
                """,
                (analysis.id, analysis.incident_id, analysis.created_at.isoformat(), _dump(analysis)),
            )
        return analysis

    def list_analyses(self, incident_id: str) -> list[AnalysisResponse]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT payload FROM analyses WHERE incident_id = ? ORDER BY created_at DESC",
                (incident_id,),
            ).fetchall()
        return [AnalysisResponse.model_validate_json(row["payload"]) for row in rows]

    def get_analysis(self, analysis_id: str) -> AnalysisResponse | None:
        with self.connect() as conn:
            row = conn.execute("SELECT payload FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
        if not row:
            return None
        return AnalysisResponse.model_validate_json(row["payload"])

    # Feedback and remediation attempts
    def save_feedback(
        self,
        feedback: FeedbackRecord,
        attempt: RemediationAttemptRecord | None = None,
    ) -> FeedbackRecord:
        with self.connect() as conn:
            incident_row = conn.execute(
                "SELECT service FROM incidents WHERE id = ?", (feedback.incident_id,)
            ).fetchone()
            service = incident_row["service"] if incident_row else "unknown"
            conn.execute(
                """
                INSERT INTO feedback (id, incident_id, service, created_at, payload)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    incident_id = excluded.incident_id,
                    service = excluded.service,
                    created_at = excluded.created_at,
                    payload = excluded.payload
                """,
                (
                    feedback.id,
                    feedback.incident_id,
                    service,
                    feedback.created_at.isoformat(),
                    _dump(feedback),
                ),
            )
            if attempt is not None:
                conn.execute(
                    """
                    INSERT INTO remediation_attempts
                    (id, incident_id, feedback_id, created_at, action, outcome, payload)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        incident_id = excluded.incident_id,
                        feedback_id = excluded.feedback_id,
                        created_at = excluded.created_at,
                        action = excluded.action,
                        outcome = excluded.outcome,
                        payload = excluded.payload
                    """,
                    (
                        attempt.id,
                        attempt.incident_id,
                        attempt.feedback_id,
                        attempt.created_at.isoformat(),
                        attempt.action,
                        attempt.outcome,
                        _dump(attempt),
                    ),
                )
            incident_row_full = conn.execute(
                "SELECT payload FROM incidents WHERE id = ?", (feedback.incident_id,)
            ).fetchone()
            if incident_row_full:
                payload = json.loads(incident_row_full["payload"])
                payload["status"] = "feedback_recorded"
                payload["updated_at"] = _utcnow_iso()
                conn.execute(
                    "UPDATE incidents SET status = ?, updated_at = ?, payload = ? WHERE id = ?",
                    ("feedback_recorded", payload["updated_at"], json.dumps(payload), feedback.incident_id),
                )
        return feedback

    def update_feedback_memory_sync(
        self, feedback_id: str, synced: bool, document_id: str | None
    ) -> None:
        with self.connect() as conn:
            row = conn.execute("SELECT payload FROM feedback WHERE id = ?", (feedback_id,)).fetchone()
            if not row:
                return
            payload = json.loads(row["payload"])
            payload["memory_synced"] = synced
            payload["memory_document_id"] = document_id
            conn.execute(
                "UPDATE feedback SET payload = ? WHERE id = ?",
                (json.dumps(payload), feedback_id),
            )

    def list_feedback(self, incident_id: str) -> list[FeedbackRecord]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT payload FROM feedback WHERE incident_id = ? ORDER BY created_at DESC",
                (incident_id,),
            ).fetchall()
        return [FeedbackRecord.model_validate_json(row["payload"]) for row in rows]

    def list_feedback_by_service(self, service: str) -> list[FeedbackRecord]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT payload FROM feedback WHERE service = ? ORDER BY created_at DESC",
                (service,),
            ).fetchall()
        return [FeedbackRecord.model_validate_json(row["payload"]) for row in rows]

    def list_remediation_attempts(self, incident_id: str) -> list[RemediationAttemptRecord]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT payload FROM remediation_attempts WHERE incident_id = ? ORDER BY created_at DESC",
                (incident_id,),
            ).fetchall()
        return [RemediationAttemptRecord.model_validate_json(row["payload"]) for row in rows]

    # Memory operations
    def record_memory_operation(self, operation: MemoryOperationRecord) -> MemoryOperationRecord:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO memory_operations
                (id, operation, bank_id, incident_id, status, request_summary, response_summary,
                 error, latency_ms, external_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    operation = excluded.operation,
                    bank_id = excluded.bank_id,
                    incident_id = excluded.incident_id,
                    status = excluded.status,
                    request_summary = excluded.request_summary,
                    response_summary = excluded.response_summary,
                    error = excluded.error,
                    latency_ms = excluded.latency_ms,
                    external_id = excluded.external_id,
                    created_at = excluded.created_at
                """,
                (
                    operation.id,
                    operation.operation,
                    operation.bank_id,
                    operation.incident_id,
                    operation.status,
                    operation.request_summary,
                    operation.response_summary,
                    operation.error,
                    operation.latency_ms,
                    operation.external_id,
                    operation.created_at.isoformat(),
                ),
            )
        return operation

    def list_memory_operations(
        self,
        limit: int = 50,
        offset: int = 0,
        operation: str | None = None,
        incident_id: str | None = None,
    ) -> tuple[list[MemoryOperationRecord], int]:
        clauses: list[str] = []
        params: list[Any] = []
        if operation:
            clauses.append("operation = ?")
            params.append(operation)
        if incident_id:
            clauses.append("incident_id = ?")
            params.append(incident_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self.connect() as conn:
            total = conn.execute(
                f"SELECT COUNT(*) AS count FROM memory_operations {where}", params
            ).fetchone()["count"]
            rows = conn.execute(
                f"""
                SELECT id, operation, bank_id, incident_id, status, request_summary, response_summary,
                       error, latency_ms, external_id, created_at
                FROM memory_operations {where}
                ORDER BY created_at DESC LIMIT ? OFFSET ?
                """,
                [*params, limit, offset],
            ).fetchall()
        items = [
            MemoryOperationRecord(
                id=row["id"],
                operation=row["operation"],
                bank_id=row["bank_id"],
                incident_id=row["incident_id"],
                status=row["status"],
                request_summary=row["request_summary"] or "",
                response_summary=row["response_summary"] or "",
                error=row["error"],
                latency_ms=row["latency_ms"] or 0,
                external_id=row["external_id"],
                created_at=datetime.fromisoformat(row["created_at"]),
            )
            for row in rows
        ]
        return items, int(total)

    # Evaluations
    def save_evaluation(self, result: EvaluationResult) -> EvaluationResult:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO evaluation_runs (id, incident_id, created_at, payload)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    incident_id = excluded.incident_id,
                    created_at = excluded.created_at,
                    payload = excluded.payload
                """,
                (result.id, result.incident_id, result.created_at.isoformat(), _dump(result)),
            )
        return result

    def list_evaluations(self, limit: int = 20, offset: int = 0) -> tuple[list[EvaluationResult], int]:
        with self.connect() as conn:
            total = conn.execute("SELECT COUNT(*) AS count FROM evaluation_runs").fetchone()["count"]
            rows = conn.execute(
                "SELECT payload FROM evaluation_runs ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (limit, offset),
            ).fetchall()
        return [EvaluationResult.model_validate_json(row["payload"]) for row in rows], int(total)

    def get_evaluation(self, evaluation_id: str) -> EvaluationResult | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT payload FROM evaluation_runs WHERE id = ?", (evaluation_id,)
            ).fetchone()
        if not row:
            return None
        return EvaluationResult.model_validate_json(row["payload"])
