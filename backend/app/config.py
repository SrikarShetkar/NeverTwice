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
    groq_context_token_limit: int = 32768
    groq_output_token_budget: int = 3000
    groq_prompt_safety_margin_tokens: int = 800
    groq_memory_max_experiences: int = 8
    groq_memory_min_experiences: int = 1
    groq_memory_experience_char_budget: int = 2500
    groq_memory_total_char_budget: int = 12000
    hindsight_api_url: str = "https://api.hindsight.ai"
    hindsight_api_key: str | None = None
    hindsight_bank_id: str = "nevertwice-incidents"
    hindsight_timeout_seconds: float = 30.0
    hindsight_max_attempts: int = 3
    database_path: str = DEFAULT_DB_PATH
    database_url: str | None = None
    cors_origins: tuple[str, ...] = field(default_factory=lambda: DEFAULT_CORS_ORIGINS)
    allow_mocks: bool = False
    api_access_password: str | None = None
    api_session_secret: str | None = None
    analysis_rate_limit_per_minute: int = 8
    memory_write_rate_limit_per_minute: int = 20
    is_vercel_deployment: bool = False

    @property
    def is_test(self) -> bool:
        return self.app_env.strip().lower() in {"test", "testing"}

    @property
    def mocks_allowed(self) -> bool:
        return self.is_test and self.allow_mocks

    @property
    def access_required(self) -> bool:
        return bool(self.api_access_password)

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
            groq_context_token_limit=_int(os.getenv("GROQ_CONTEXT_TOKEN_LIMIT"), 32768),
            groq_output_token_budget=_int(os.getenv("GROQ_OUTPUT_TOKEN_BUDGET"), 3000),
            groq_prompt_safety_margin_tokens=_int(
                os.getenv("GROQ_PROMPT_SAFETY_MARGIN_TOKENS"), 800
            ),
            groq_memory_max_experiences=_int(
                os.getenv("GROQ_MEMORY_MAX_EXPERIENCES"), 8
            ),
            groq_memory_min_experiences=_int(
                os.getenv("GROQ_MEMORY_MIN_EXPERIENCES"), 1
            ),
            groq_memory_experience_char_budget=_int(
                os.getenv("GROQ_MEMORY_EXPERIENCE_CHAR_BUDGET"), 2500
            ),
            groq_memory_total_char_budget=_int(
                os.getenv("GROQ_MEMORY_TOTAL_CHAR_BUDGET"), 12000
            ),
            hindsight_api_url=os.getenv("HINDSIGHT_API_URL", "https://api.hindsight.ai").rstrip("/"),
            hindsight_api_key=os.getenv("HINDSIGHT_API_KEY") or None,
            hindsight_bank_id=os.getenv("HINDSIGHT_BANK_ID", "nevertwice-incidents"),
            hindsight_timeout_seconds=_float(os.getenv("HINDSIGHT_TIMEOUT_SECONDS"), 30.0),
            hindsight_max_attempts=_int(os.getenv("HINDSIGHT_MAX_ATTEMPTS"), 3),
            database_path=os.getenv("DATABASE_PATH", DEFAULT_DB_PATH),
            database_url=os.getenv("DATABASE_URL") or None,
            cors_origins=origins,
            allow_mocks=_bool(os.getenv("ALLOW_MOCKS"), False),
            api_access_password=os.getenv("APP_ACCESS_PASSWORD") or None,
            api_session_secret=os.getenv("APP_SESSION_SECRET") or None,
            analysis_rate_limit_per_minute=_int(
                os.getenv("ANALYSIS_RATE_LIMIT_PER_MINUTE"), 8
            ),
            memory_write_rate_limit_per_minute=_int(
                os.getenv("MEMORY_WRITE_RATE_LIMIT_PER_MINUTE"), 20
            ),
            is_vercel_deployment=os.getenv("VERCEL_ENV", "").lower()
            in {"production", "preview"},
        )
