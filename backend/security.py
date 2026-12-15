"""Authentication, tenancy, rate limiting and HTTP hardening."""
from __future__ import annotations

import re
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Deque, Dict, Optional

from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware

import auth as auth_tokens
import storage
from config import settings

_CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,128}$")


@dataclass(frozen=True)
class Principal:
    owner: str  # stable key that owns sessions / embeds / usage
    user_id: Optional[str]
    email: Optional[str]
    workspace_hint: Optional[str] = None  # X-Workspace-Id header, used for plan limits

    @property
    def is_authenticated(self) -> bool:
        return self.user_id is not None


def get_principal(request: Request) -> Principal:
    """FastAPI dependency resolving who is calling.

    * Signed-in users: token issued by /api/auth/login -> owner "user:<id>".
    * Anonymous trial users (only when AUTH_REQUIRED=false): a random client id
      the browser generates once -> owner "anon:<id>".
    """
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        claims = auth_tokens.verify_token(auth[7:].strip())
        principal = Principal(owner=f"user:{claims['sub']}", user_id=claims["sub"], email=claims.get("email"),
                              workspace_hint=(request.headers.get("x-workspace-id") or "").strip() or None)
    elif settings.auth_required:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    else:
        client_id = request.headers.get("x-client-id", "")
        if not _CLIENT_ID_RE.match(client_id):
            raise HTTPException(status_code=401, detail="Missing client identifier.")
        principal = Principal(owner=f"anon:{client_id}", user_id=None, email=None)

    _rate_limit(principal.owner)
    request.state.principal = principal
    return principal


# ---------------------------------------------------------------------------
# Rate limiting (per owner, sliding one-minute window, per process)
# ---------------------------------------------------------------------------
_hits: Dict[str, Deque[float]] = defaultdict(deque)
_hits_lock = threading.Lock()


def _rate_limit(key: str) -> None:
    now = time.monotonic()
    with _hits_lock:
        q = _hits[key]
        while q and q[0] < now - 60:
            q.popleft()
        if len(q) >= settings.rate_limit_per_minute:
            raise HTTPException(status_code=429, detail="Too many requests. Please slow down.")
        q.append(now)


def ensure_ai_quota(principal: Principal) -> None:
    if principal.is_authenticated:
        from context import membership  # local import: context depends on this module
        import plans

        ws = membership(principal.user_id, principal.workspace_hint) or membership(principal.user_id, None)
        limit = plans.limits((ws or {}).get("plan", "free"))["ai_daily"]
    else:
        limit = settings.ai_daily_limit_anonymous
    if limit > 0 and storage.ai_calls_today(principal.owner) >= limit:
        msg = ("Daily AI limit reached for your plan. Upgrade for more." if principal.is_authenticated
               else "Daily AI limit reached. Sign in to continue.")
        raise HTTPException(status_code=429, detail=msg)


# ---------------------------------------------------------------------------
# Security headers
# ---------------------------------------------------------------------------
class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        h = response.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        # Embeds set their own frame-ancestors policy; everything else must not be framed.
        if "content-security-policy" not in h:
            h["Content-Security-Policy"] = "frame-ancestors 'none'"
            h.setdefault("X-Frame-Options", "DENY")
        if settings.is_production:
            h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response
