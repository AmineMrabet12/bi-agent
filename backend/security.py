"""Authentication, tenancy, rate limiting and HTTP hardening."""
from __future__ import annotations

import re
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Deque, Dict, Optional

import jwt
from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware

import storage
from config import settings

_CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,128}$")
_jwks_client: Optional[jwt.PyJWKClient] = None


@dataclass(frozen=True)
class Principal:
    owner: str  # stable key that owns sessions / embeds / usage
    user_id: Optional[str]
    email: Optional[str]

    @property
    def is_authenticated(self) -> bool:
        return self.user_id is not None


def _verify_supabase_token(token: str) -> dict:
    """Verify a Supabase access token (HS256 legacy secret or asymmetric JWKS)."""
    global _jwks_client
    options = {"require": ["exp", "sub"]}
    try:
        header = jwt.get_unverified_header(token)
        alg = header.get("alg", "")
        if alg == "HS256":
            if not settings.supabase_jwt_secret:
                raise HTTPException(status_code=401, detail="Server is not configured to verify this token")
            return jwt.decode(token, settings.supabase_jwt_secret, algorithms=["HS256"],
                              audience="authenticated", options=options)
        if alg in {"ES256", "RS256", "EdDSA"} and settings.supabase_url:
            if _jwks_client is None:
                _jwks_client = jwt.PyJWKClient(f"{settings.supabase_url}/auth/v1/.well-known/jwks.json",
                                               cache_keys=True, lifespan=3600)
            key = _jwks_client.get_signing_key_from_jwt(token)
            return jwt.decode(token, key.key, algorithms=[alg], audience="authenticated", options=options)
    except HTTPException:
        raise
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired session. Please sign in again.")
    raise HTTPException(status_code=401, detail="Unsupported token")


def get_principal(request: Request) -> Principal:
    """FastAPI dependency resolving who is calling.

    * Signed-in users: verified Supabase JWT -> owner "user:<sub>".
    * Anonymous trial users (only when AUTH_REQUIRED=false): a random client id
      the browser generates once -> owner "anon:<id>".
    """
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        claims = _verify_supabase_token(auth[7:].strip())
        principal = Principal(owner=f"user:{claims['sub']}", user_id=claims["sub"], email=claims.get("email"))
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
    limit = settings.ai_daily_limit_user if principal.is_authenticated else settings.ai_daily_limit_anonymous
    if limit > 0 and storage.ai_calls_today(principal.owner) >= limit:
        msg = ("Daily AI limit reached for your plan." if principal.is_authenticated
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
