from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = str(BACKEND_DIR / "data" / "nevertwice.db")
DEFAULT_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
)


def _bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _float(value: str | None, default: float) -> float:
    if value is None or not value.strip():
        return default
    try:
        return float(value)
    except ValueError:
        return default


def _int(value: str | None, default: int) -> int:
    if value is None or not value.strip():
        return default
    try:
        return int(value)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    app_name: str = "NeverTwice"
    app_version: str = "0.1.0"
    app_env: str = "development"
    groq_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_timeout_seconds: float = 30.0
    groq_max_retries: int = 2
    hindsight_api_url: str = "https://api.hindsight.ai"
    hindsight_api_key: str | None = None
    hindsight_bank_id: str = "nevertwice-incidents"
    hindsight_timeout_seconds: float = 30.0
    hindsight_max_attempts: int = 3
    database_path: str = DEFAULT_DB_PATH
    cors_origins: tuple[str, ...] = field(default_factory=lambda: DEFAULT_CORS_ORIGINS)
    allow_mocks: bool = False

    @property
    def is_test(self) -> bool:
        return self.app_env.strip().lower() in {"test", "testing"}

    @property
    def mocks_allowed(self) -> bool:
        return self.is_test and self.allow_mocks

    @property
    def groq_configured(self) -> bool:
        return bool(self.groq_api_key)

    @property
    def hindsight_configured(self) -> bool:
        return bool(self.hindsight_api_url and self.hindsight_api_key)

    @classmethod
    def from_env(cls, load_env_file: bool = True) -> "Settings":
        if load_env_file:
            env_path = BACKEND_DIR / ".env"
            if env_path.exists():
                load_dotenv(env_path, override=False)
        origins_raw = os.getenv("CORS_ORIGINS", "")
        origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip()) or DEFAULT_CORS_ORIGINS
        return cls(
            app_name=os.getenv("APP_NAME", "NeverTwice"),
            app_version=os.getenv("APP_VERSION", "0.1.0"),
            app_env=os.getenv("APP_ENV", "development"),
            groq_api_key=os.getenv("GROQ_API_KEY") or None,
            groq_model=os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
            groq_timeout_seconds=_float(os.getenv("GROQ_TIMEOUT_SECONDS"), 30.0),
            groq_max_retries=_int(os.getenv("GROQ_MAX_RETRIES"), 2),
            hindsight_api_url=os.getenv("HINDSIGHT_API_URL", "https://api.hindsight.ai").rstrip("/"),
            hindsight_api_key=os.getenv("HINDSIGHT_API_KEY") or None,
            hindsight_bank_id=os.getenv("HINDSIGHT_BANK_ID", "nevertwice-incidents"),
            hindsight_timeout_seconds=_float(os.getenv("HINDSIGHT_TIMEOUT_SECONDS"), 30.0),
            hindsight_max_attempts=_int(os.getenv("HINDSIGHT_MAX_ATTEMPTS"), 3),
            database_path=os.getenv("DATABASE_PATH", DEFAULT_DB_PATH),
            cors_origins=origins,
            allow_mocks=_bool(os.getenv("ALLOW_MOCKS"), False),
        )
