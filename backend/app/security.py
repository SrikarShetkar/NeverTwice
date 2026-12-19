from __future__ import annotations

import base64
import hashlib
import hmac
import time

from fastapi import Request

from app.config import Settings

ACCESS_COOKIE_NAME = "nevertwice_access"
ACCESS_SESSION_SECONDS = 12 * 60 * 60


def create_access_session(secret: str, now: int | None = None) -> tuple[str, int]:
    expires_at = (int(time.time()) if now is None else now) + ACCESS_SESSION_SECONDS
    payload = str(expires_at)
    signature = hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest()
    encoded_signature = base64.urlsafe_b64encode(signature).decode().rstrip("=")
    return f"{payload}.{encoded_signature}", expires_at


def is_valid_access_session(
    token: str | None,
    secret: str | None,
    now: int | None = None,
) -> bool:
    if not token or not secret:
        return False
    try:
        payload, provided_signature = token.split(".", maxsplit=1)
        expires_at = int(payload)
    except (ValueError, TypeError):
        return False
    current_time = int(time.time()) if now is None else now
    if expires_at <= current_time:
        return False
    expected_signature = hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest()
    expected_encoded = base64.urlsafe_b64encode(expected_signature).decode().rstrip("=")
    return hmac.compare_digest(provided_signature, expected_encoded)


def is_api_request(path: str) -> bool:
    return path == "/api" or path.startswith("/api/")


def rate_limit_policy(method: str, path: str, settings: Settings) -> tuple[str, int] | None:
    if method == "POST" and path == "/api/auth/session":
        return "login", 10
    if method != "POST":
        return None
    if (
        path.endswith("/analyze")
        or path.endswith("/risk-check")
        or path in {
            "/api/memory/recall",
            "/api/memory/reflect",
            "/api/evaluation/compare",
        }
    ):
        return "analysis", settings.analysis_rate_limit_per_minute
    if path == "/api/incidents" or path.endswith("/feedback"):
        return "memory-write", settings.memory_write_rate_limit_per_minute
    return None


def rate_limit_key(request: Request, settings: Settings, policy: str) -> str:
    client_ip = None
    if settings.is_vercel_deployment:
        client_ip = request.headers.get("x-real-ip")
    if not client_ip and request.client:
        client_ip = request.client.host
    client_ip = client_ip or "unknown"
    salt = settings.api_session_secret or "nevertwice-local-rate-limit"
    digest = hmac.new(salt.encode(), client_ip.encode(), hashlib.sha256).hexdigest()
    return f"{policy}:{digest}"


def status_payload(settings: Settings, request: Request) -> dict[str, bool]:
    authenticated = is_valid_access_session(
        request.cookies.get(ACCESS_COOKIE_NAME),
        settings.api_session_secret,
    )
    return {"required": settings.access_required, "authenticated": authenticated}
