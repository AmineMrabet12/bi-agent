"""Accounts: password hashing, sign-in tokens and the login throttle."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Deque, Dict

import jwt
from fastapi import HTTPException

from config import settings

ISSUER = "agent-bi"
_ALG = "HS256"

# scrypt parameters (OWASP: N=2^17, r=8, p=1 is the current recommendation).
_N, _R, _P, _DKLEN = 2 ** 17, 8, 1, 32
_MAXMEM = 256 * 1024 * 1024

EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$")


# ---------------------------------------------------------------------------
# Passwords
# ---------------------------------------------------------------------------
def password_problems(pw: str) -> list[str]:
    """Same rules as the sign-up form, enforced again on the server."""
    issues = []
    if len(pw) < 8:
        issues.append("at least 8 characters")
    if len(pw) > 256:
        issues.append("at most 256 characters")
    if not re.search(r"[A-Z]", pw):
        issues.append("an uppercase letter")
    if not re.search(r"[a-z]", pw):
        issues.append("a lowercase letter")
    if not re.search(r"[0-9]", pw):
        issues.append("a number")
    if not re.search(r"[^A-Za-z0-9]", pw):
        issues.append("a special character")
    return issues


def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(pw.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=_DKLEN, maxmem=_MAXMEM)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(dk)}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, dk = stored.split("$")
        if algo != "scrypt":
            return False
        expected = base64.b64decode(dk)
        got = hashlib.scrypt(pw.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                             dklen=len(expected), maxmem=_MAXMEM)
        return hmac.compare_digest(got, expected)
    except (ValueError, TypeError):
        return False


# Used when the e-mail is unknown, so a failed sign-in takes the same time either way.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def burn_time(pw: str) -> None:
    verify_password(pw, _DUMMY_HASH)


# ---------------------------------------------------------------------------
# Tokens
# ---------------------------------------------------------------------------
def _load_secret() -> str:
    if settings.auth_secret:
        if len(settings.auth_secret) < 32:
            raise RuntimeError("AUTH_SECRET must be at least 32 characters.")
        return settings.auth_secret
    if settings.is_production:
        raise RuntimeError("AUTH_SECRET is required in production.")
    # Development: generate once and keep it so sign-ins survive restarts.
    path: Path = settings.data_dir / ".auth_secret"
    if path.exists():
        return path.read_text().strip()
    secret = secrets.token_urlsafe(48)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(secret)
    return secret


_SECRET = _load_secret()


def issue_token(user_id: str, email: str) -> Dict[str, object]:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(days=settings.auth_token_days)
    token = jwt.encode(
        {"sub": user_id, "email": email, "iss": ISSUER, "iat": now, "exp": exp},
        _SECRET, algorithm=_ALG,
    )
    return {"access_token": token, "expires_at": int(exp.timestamp())}


def verify_token(token: str) -> dict:
    try:
        return jwt.decode(token, _SECRET, algorithms=[_ALG], issuer=ISSUER,
                          options={"require": ["exp", "sub", "iss"]})
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Your session has expired. Please sign in again.")


# ---------------------------------------------------------------------------
# Login throttle: 10 failed attempts per e-mail+IP in 15 minutes (per process)
# ---------------------------------------------------------------------------
_fails: Dict[str, Deque[float]] = defaultdict(deque)
_fails_lock = threading.Lock()
_WINDOW, _MAX_FAILS = 15 * 60, 10


def _fail_key(email: str, ip: str) -> str:
    return f"{email}|{ip}"


def check_throttle(email: str, ip: str) -> None:
    now = time.monotonic()
    with _fails_lock:
        q = _fails[_fail_key(email, ip)]
        while q and q[0] < now - _WINDOW:
            q.popleft()
        if len(q) >= _MAX_FAILS:
            raise HTTPException(status_code=429, detail="Too many failed attempts. Try again in 15 minutes.")


def record_failure(email: str, ip: str) -> None:
    with _fails_lock:
        _fails[_fail_key(email, ip)].append(time.monotonic())


def clear_failures(email: str, ip: str) -> None:
    with _fails_lock:
        _fails.pop(_fail_key(email, ip), None)
