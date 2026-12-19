from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from app.database import Database

DATA_TABLES = (
    "incidents",
    "analyses",
    "feedback",
    "remediation_attempts",
    "memory_operations",
    "evaluation_runs",
)


def copy_sqlite_data(source_path: str | Path, target: Database) -> dict[str, int]:
    source_file = Path(source_path)
    if not source_file.is_file():
        raise FileNotFoundError(f"SQLite source database does not exist: {source_file}")
    if not target.is_postgres and source_file.resolve() == Path(target.path).resolve():
        raise ValueError("Source and destination databases must be different files.")

    counts: dict[str, int] = {}
    with closing(sqlite3.connect(source_file)) as source:
        source.row_factory = sqlite3.Row
        existing_tables = {
            row["name"]
            for row in source.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }
        with target.connect() as destination:
            for table in DATA_TABLES:
                if table not in existing_tables:
                    counts[table] = 0
                    continue
                columns = [
                    row["name"]
                    for row in source.execute(f"PRAGMA table_info({table})").fetchall()
                ]
                if not columns or "id" not in columns:
                    raise ValueError(f"SQLite table {table!r} has no supported id column.")
                column_list = ", ".join(columns)
                placeholders = ", ".join("?" for _ in columns)
                rows = source.execute(
                    f"SELECT {column_list} FROM {table} ORDER BY id"
                ).fetchall()
                inserted = 0
                for row in rows:
                    values = tuple(row[column] for column in columns)
                    result = destination.execute(
                        f"""
                        INSERT INTO {table} ({column_list})
                        VALUES ({placeholders})
                        ON CONFLICT(id) DO NOTHING
                        """,
                        values,
                    )
                    stored = destination.execute(
                        f"SELECT {column_list} FROM {table} WHERE id = ?",
                        (row["id"],),
                    ).fetchone()
                    stored_values = tuple(
                        stored[column] if isinstance(stored, dict) else stored[index]
                        for index, column in enumerate(columns)
                    )
                    if stored_values != values:
                        raise ValueError(
                            f"Conflicting destination row for {table} id {row['id']!r}; "
                            "no existing row was overwritten."
                        )
                    inserted += int(result.rowcount > 0)
                counts[table] = inserted
    return counts


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Copy existing NeverTwice SQLite records into PostgreSQL without overwriting rows."
    )
    parser.add_argument("--source", required=True, help="Path to the existing SQLite database.")
    parser.add_argument(
        "--database-url",
        default=os.getenv("DATABASE_URL"),
        help="PostgreSQL connection string; defaults to DATABASE_URL.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    database_url = args.database_url
    if not database_url or not database_url.startswith(("postgres://", "postgresql://")):
        print("ERROR: set DATABASE_URL to a PostgreSQL connection string.", file=sys.stderr)
        return 2
    try:
        counts = copy_sqlite_data(args.source, Database(database_url, require_ssl=True))
    except Exception as exc:
        print(
            f"ERROR: SQLite migration stopped safely ({type(exc).__name__}); "
            "destination rows were not overwritten.",
            file=sys.stderr,
        )
        return 1
    for table, count in counts.items():
        print(f"{table}: {count} row(s) copied")
    print("Migration complete. Source SQLite data was not modified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
