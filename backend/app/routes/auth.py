from __future__ import annotations

import hmac

from fastapi import APIRouter, HTTPException, Request, Response

from app.config import Settings
from app.errors import AppError
from app.schemas import AccessSessionRequest, AccessSessionStatus
from app.security import (
    ACCESS_COOKIE_NAME,
    ACCESS_SESSION_SECONDS,
    create_access_session,
    status_payload,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/session", response_model=AccessSessionStatus)
async def access_session_status(request: Request) -> AccessSessionStatus:
    settings: Settings = request.app.state.settings
    return AccessSessionStatus(**status_payload(settings, request))


@router.post("/session", response_model=AccessSessionStatus)
async def create_access_session_cookie(
    payload: AccessSessionRequest,
    request: Request,
    response: Response,
) -> AccessSessionStatus:
    settings: Settings = request.app.state.settings
    configured_password = settings.api_access_password
    session_secret = settings.api_session_secret
    if not configured_password or not session_secret:
        raise AppError(
            503,
            "ACCESS_NOT_CONFIGURED",
            "Application access is not configured.",
            retryable=False,
        )
    if not hmac.compare_digest(
        payload.password.get_secret_value().encode(),
        configured_password.encode(),
    ):
        raise HTTPException(status_code=401, detail="Invalid access password.")

    token, expires_at = create_access_session(session_secret)
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=token,
        max_age=ACCESS_SESSION_SECONDS,
        expires=expires_at,
        httponly=True,
        secure=settings.is_vercel_deployment,
        samesite="strict",
        path="/",
    )
    return AccessSessionStatus(required=True, authenticated=True)
