from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import RequestResponseEndpoint
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import Response

from app.agents.incident_agent import IncidentAgent
from app.config import Settings
from app.database import Database
from app.errors import AppError
from app.routes import auth as auth_routes
from app.routes import evaluation as evaluation_routes
from app.routes import incidents as incident_routes
from app.routes import memory as memory_routes
from app.schemas import ErrorBody, ErrorResponse, HealthResponse
from app.security import (
    ACCESS_COOKIE_NAME,
    is_api_request,
    is_valid_access_session,
    rate_limit_key,
    rate_limit_policy,
)
from app.services.evaluation import EvaluationService
from app.services.hindsight_service import HindsightService
from app.services.llm_service import LLMService
from app.services.sanitize import redact_structure

logger = logging.getLogger(__name__)


def _error_response(
    status_code: int,
    code: str,
    message: str,
    *,
    details: Any = None,
    retryable: bool = False,
) -> JSONResponse:
    body = ErrorResponse(
        error=ErrorBody(
            code=code,
            message=message,
            details=redact_structure(details) if details is not None else None,
            retryable=retryable,
        )
    )
    return JSONResponse(status_code=status_code, content=body.model_dump(mode="json"))


def create_app(
    settings: Settings | None = None,
    hindsight_service: HindsightService | None = None,
    llm_service: LLMService | None = None,
) -> FastAPI:
    resolved_settings = settings or Settings.from_env()
    if resolved_settings.access_required and not resolved_settings.api_session_secret:
        raise ValueError("APP_SESSION_SECRET is required when APP_ACCESS_PASSWORD is configured.")
    if "*" in resolved_settings.cors_origins:
        raise ValueError("CORS_ORIGINS must not contain '*' when credentialed sessions are enabled.")
    if resolved_settings.is_vercel_deployment:
        if not resolved_settings.database_url:
            raise ValueError("DATABASE_URL is required for Vercel deployments.")
        if not resolved_settings.api_access_password:
            raise ValueError("APP_ACCESS_PASSWORD is required for Vercel deployments.")
        if not resolved_settings.api_session_secret or len(resolved_settings.api_session_secret) < 32:
            raise ValueError("APP_SESSION_SECRET must be at least 32 characters on Vercel.")
    db = Database(
        resolved_settings.database_url or resolved_settings.database_path,
        require_ssl=resolved_settings.is_vercel_deployment,
    )
    hindsight = hindsight_service or HindsightService(resolved_settings)
    llm = llm_service or LLMService(resolved_settings)
    agent = IncidentAgent(resolved_settings, db, hindsight, llm)
    evaluation_service = EvaluationService(agent, db)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        yield
        client = getattr(application.state.hindsight, "_client", None)
        close = getattr(client, "aclose", None)
        if callable(close):
            try:
                await close()
            except Exception:
                logger.warning("Failed to close Hindsight client during shutdown", exc_info=True)

    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        description=(
            "NeverTwice: an advisory incident response analyst with Hindsight persistent memory, "
            "deterministic failure intelligence, and stateless baseline evaluation."
        ),
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.state.db = db
    application.state.hindsight = hindsight
    application.state.llm = llm
    application.state.agent = agent
    application.state.evaluation = evaluation_service

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved_settings.cors_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.middleware("http")
    async def enforce_access_and_rate_limits(
        request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        path = request.url.path
        if request.method != "OPTIONS":
            policy = rate_limit_policy(request.method, path, resolved_settings)
            if policy:
                policy_name, limit = policy
                bucket = int(time.time() // 60)
                key = rate_limit_key(request, resolved_settings, policy_name)
                if not request.app.state.db.consume_rate_limit(key, bucket, limit):
                    retry_after = 60 - int(time.time()) % 60
                    response = _error_response(
                        429,
                        "RATE_LIMITED",
                        "This operation is temporarily rate limited. Try again shortly.",
                        details={"retry_after_seconds": retry_after},
                        retryable=True,
                    )
                    response.headers["Retry-After"] = str(retry_after)
                    return response

            if (
                resolved_settings.access_required
                and is_api_request(path)
                and path != "/api/auth/session"
                and not is_valid_access_session(
                    request.cookies.get(ACCESS_COOKIE_NAME),
                    resolved_settings.api_session_secret,
                )
            ):
                return _error_response(
                    401,
                    "ACCESS_REQUIRED",
                    "Sign in to access this application.",
                    retryable=False,
                )
        return await call_next(request)

    @application.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        return _error_response(
            exc.status_code,
            exc.code,
            exc.message,
            details=exc.details,
            retryable=exc.retryable,
        )

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = [
            {
                "loc": [str(part) for part in error.get("loc", ())],
                "msg": str(error.get("msg", "Invalid value")),
                "type": str(error.get("type", "value_error")),
            }
            for error in exc.errors()
        ]
        return _error_response(
            422,
            "VALIDATION_ERROR",
            "Request validation failed.",
            details=details,
            retryable=False,
        )

    @application.exception_handler(StarletteHTTPException)
    async def http_error_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        code = {404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}.get(exc.status_code, "HTTP_ERROR")
        message = str(exc.detail) if exc.detail else "HTTP request failed."
        return _error_response(exc.status_code, code, message, retryable=False)

    @application.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "Unhandled error method=%s path=%s", request.method, request.url.path
        )
        return _error_response(
            500,
            "INTERNAL_SERVER_ERROR",
            "An unexpected internal error occurred.",
            retryable=False,
        )

    @application.get("/health", response_model=HealthResponse, tags=["health"])
    async def health(request: Request) -> HealthResponse:
        current_settings: Settings = request.app.state.settings
        database_ok = request.app.state.db.ping()
        return HealthResponse(
            status="ok" if database_ok else "degraded",
            app=current_settings.app_name,
            version=current_settings.app_version,
            app_env=current_settings.app_env,
            database="ok" if database_ok else "error",
            database_backend=request.app.state.db.backend,
            access_required=current_settings.access_required,
            hindsight_configured=request.app.state.hindsight.configured,
            groq_configured=request.app.state.llm.configured,
            hindsight_bank_id=current_settings.hindsight_bank_id,
            mocks_allowed=current_settings.mocks_allowed,
        )

    application.include_router(auth_routes.router)
    application.include_router(incident_routes.router)
    application.include_router(memory_routes.router)
    application.include_router(evaluation_routes.router)
    return application


app = create_app()
