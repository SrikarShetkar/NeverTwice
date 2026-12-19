from __future__ import annotations

import json

import pytest

from app.database import Database
from scripts.migrate_sqlite_to_postgres import copy_sqlite_data


def insert_incident(db: Database, incident_id: str, payload: str) -> None:
    with db.connect() as conn:
        conn.execute(
            """
            INSERT INTO incidents (id, created_at, updated_at, status, service, payload)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (incident_id, "2026-01-01T00:00:00+00:00", "2026-01-01T00:00:00+00:00", "new", "test", payload),
        )


def test_sqlite_migration_is_idempotent_and_preserves_rows(tmp_path) -> None:
    source = Database(str(tmp_path / "source.db"))
    target = Database(str(tmp_path / "target.db"))
    payload = json.dumps({"id": "inc_source", "detail": "preserve"})
    insert_incident(source, "inc_source", payload)

    assert copy_sqlite_data(source.path, target) == {
        "incidents": 1,
        "analyses": 0,
        "feedback": 0,
        "remediation_attempts": 0,
        "memory_operations": 0,
        "evaluation_runs": 0,
    }
    assert copy_sqlite_data(source.path, target)["incidents"] == 0
    with target.connect() as conn:
        stored = conn.execute(
            "SELECT payload FROM incidents WHERE id = ?", ("inc_source",)
        ).fetchone()
    assert stored["payload"] == payload


def test_sqlite_migration_does_not_overwrite_conflicting_destination_row(tmp_path) -> None:
    source = Database(str(tmp_path / "source.db"))
    target = Database(str(tmp_path / "target.db"))
    insert_incident(source, "inc_conflict", '{"id":"inc_conflict","source":"old"}')
    insert_incident(target, "inc_conflict", '{"id":"inc_conflict","source":"new"}')

    with pytest.raises(ValueError, match="no existing row was overwritten"):
        copy_sqlite_data(source.path, target)
    with target.connect() as conn:
        stored = conn.execute(
            "SELECT payload FROM incidents WHERE id = ?", ("inc_conflict",)
        ).fetchone()
    assert stored["payload"] == '{"id":"inc_conflict","source":"new"}'


def test_rate_limit_counter_resets_for_a_new_window(tmp_path) -> None:
    db = Database(str(tmp_path / "rate-limit.db"))

    assert db.consume_rate_limit("analysis:client", 100, 2) is True
    assert db.consume_rate_limit("analysis:client", 100, 2) is True
    assert db.consume_rate_limit("analysis:client", 100, 2) is False
    assert db.consume_rate_limit("analysis:client", 101, 2) is True
