from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
import uuid
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import BACKEND_DIR, Settings  # noqa: E402
from app.database import Database  # noqa: E402
from app.errors import HindsightError  # noqa: E402
from app.schemas import HistoricalExperience, MemoryOperationRecord  # noqa: E402
from app.services.hindsight_service import HindsightService  # noqa: E402
from app.services.memory_utils import experience_document_id  # noqa: E402


def load_seed_experiences(path: Path) -> list[HistoricalExperience]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError("seed dataset must be a JSON list of HistoricalExperience objects")
    experiences: list[HistoricalExperience] = []
    seen_ids: set[str] = set()
    for index, item in enumerate(raw):
        experience = HistoricalExperience.model_validate(item)
        if experience.incident_id in seen_ids:
            raise ValueError(f"duplicate incident_id at index {index}: {experience.incident_id}")
        seen_ids.add(experience.incident_id)
        experiences.append(experience)
    return experiences


async def seed(
    experiences: list[HistoricalExperience],
    settings: Settings,
    db: Database,
    dry_run: bool,
    limit: int | None,
) -> int:
    selected = experiences[:limit] if limit is not None else experiences
    if dry_run:
        print(
            f"Dry run: validated {len(selected)} synthetic experiences for bank "
            f"'{settings.hindsight_bank_id}'; no Hindsight calls were made."
        )
        return 0
    if not settings.hindsight_configured:
        print(
            "ERROR: Hindsight is not configured. Set HINDSIGHT_API_URL and HINDSIGHT_API_KEY in "
            "backend/.env before seeding.",
            file=sys.stderr,
        )
        return 1

    service = HindsightService(settings)
    now = datetime.now(timezone.utc)
    started = time.perf_counter()
    try:
        await service.ensure_bank()
    except HindsightError as exc:
        db.record_memory_operation(
            MemoryOperationRecord(
                id=f"mem_seed_{uuid.uuid4().hex}",
                operation="bank_create",
                bank_id=settings.hindsight_bank_id,
                incident_id=None,
                status="failed",
                request_summary=f"seed bank {settings.hindsight_bank_id}",
                error=f"{exc.code}: {exc.message}",
                latency_ms=int((time.perf_counter() - started) * 1000),
                created_at=now,
            )
        )
        print(f"ERROR seeding bank: {exc.code}: {exc.message}", file=sys.stderr)
        await _close_service(service)
        return 1
    db.record_memory_operation(
        MemoryOperationRecord(
            id=f"mem_seed_{uuid.uuid4().hex}",
            operation="bank_create",
            bank_id=settings.hindsight_bank_id,
            incident_id=None,
            status="success",
            request_summary=f"seed bank {settings.hindsight_bank_id}",
            response_summary="bank ready",
            latency_ms=int((time.perf_counter() - started) * 1000),
            created_at=now,
        )
    )

    seeded = 0
    try:
        for index, experience in enumerate(selected, start=1):
            document_id = experience_document_id(experience)
            operation_started = time.perf_counter()
            try:
                result = await service.retain_experience(
                    experience,
                    document_id=document_id,
                    update_mode="replace",
                )
            except HindsightError as exc:
                db.record_memory_operation(
                    MemoryOperationRecord(
                        id=f"mem_seed_{uuid.uuid4().hex}",
                        operation="retain",
                        bank_id=settings.hindsight_bank_id,
                        incident_id=experience.incident_id,
                        status="failed",
                        request_summary=f"seed synthetic experience {experience.incident_id} (replace)",
                        error=f"{exc.code}: {exc.message}",
                        latency_ms=int((time.perf_counter() - operation_started) * 1000),
                        created_at=datetime.now(timezone.utc),
                    )
                )
                print(
                    f"ERROR seeding {experience.incident_id}: {exc.code}: {exc.message}",
                    file=sys.stderr,
                )
                return 1
            latency_ms = int((time.perf_counter() - operation_started) * 1000)
            db.record_memory_operation(
                MemoryOperationRecord(
                    id=f"mem_seed_{uuid.uuid4().hex}",
                    operation="retain",
                    bank_id=settings.hindsight_bank_id,
                    incident_id=experience.incident_id,
                    status="success",
                    request_summary=f"seed synthetic experience {experience.incident_id} (replace)",
                    response_summary=(
                        f"document_id={document_id} items_count={result.get('items_count', 0)}"
                    ),
                    latency_ms=latency_ms,
                    external_id=str(result.get("external_id") or document_id),
                    created_at=datetime.now(timezone.utc),
                )
            )
            seeded += 1
            print(f"[{index}/{len(selected)}] seeded {experience.incident_id} -> {document_id}")
        print(
            f"Done: seeded {seeded} synthetic experiences into Hindsight bank "
            f"'{settings.hindsight_bank_id}' with idempotent update_mode=replace."
        )
        return 0
    finally:
        await _close_service(service)


async def _close_service(service: HindsightService) -> None:
    client = getattr(service, "_client", None)
    close = getattr(client, "aclose", None)
    if callable(close):
        try:
            await close()
        except Exception:
            pass


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Seed synthetic NeverTwice incidents into Hindsight memory idempotently "
            "(document_id + update_mode=replace)."
        )
    )
    parser.add_argument(
        "--data",
        type=Path,
        default=BACKEND_DIR / "data" / "seed_incidents.json",
        help="Path to the synthetic seed JSON dataset.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate the dataset and print the plan without calling Hindsight.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Seed only the first N experiences (useful for a smoke test).",
    )
    parser.add_argument(
        "--bank-id",
        type=str,
        default=None,
        help="Override HINDSIGHT_BANK_ID for this run.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    settings = Settings.from_env()
    if args.bank_id:
        settings = replace(settings, hindsight_bank_id=args.bank_id)
    try:
        experiences = load_seed_experiences(args.data)
    except Exception as exc:
        print(f"ERROR: invalid seed dataset {args.data}: {exc}", file=sys.stderr)
        return 2
    if args.limit is not None and args.limit < 1:
        print("ERROR: --limit must be at least 1", file=sys.stderr)
        return 2
    db = Database(settings.database_url or settings.database_path)
    return asyncio.run(seed(experiences, settings, db, args.dry_run, args.limit))


if __name__ == "__main__":
    raise SystemExit(main())
