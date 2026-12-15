"""Sign in with Google or Microsoft (OpenID Connect, authorization code flow + PKCE).

Setup: create an OAuth client at the provider with the redirect URI
    {PUBLIC_BASE_URL}/api/auth/oauth/google/callback      (or /microsoft/callback)
then set GOOGLE_CLIENT_ID/SECRET or MICROSOFT_CLIENT_ID/SECRET (+ MICROSOFT_TENANT).

Flow: /start stores state, nonce and the PKCE verifier (10 minutes) and redirects to
the provider. /callback checks the state, exchanges the code, verifies the ID token
(signature from the provider's JWKS, issuer, audience, expiry, nonce), signs the user
in or up, then redirects to the app with a one-time code (2 minutes) that the app
exchanges for a session at /exchange. Tokens never appear in URLs.

Linking: a Google account with a verified e-mail joins an existing account with the
same address. Microsoft does not guarantee e-mail ownership, so it never takes over
an existing password account (the user signs in with the password instead).
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, insert, select, update

import account
import audit
import auth
import db
from config import settings
from security import _rate_limit
from workspaces import create_workspace

router = APIRouter(prefix="/api/auth/oauth")
TRANSPORT: Optional[httpx.BaseTransport] = None  # tests use httpx.MockTransport
OS, U, IDN = db.oauth_states, db.users, db.identities
_JWKS_CACHE: Dict[str, Any] = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def providers() -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    if settings.google_client_id:
        out["google"] = {
            "label": "Google", "client_id": settings.google_client_id, "client_secret": settings.google_client_secret,
            "authorize": "https://accounts.google.com/o/oauth2/v2/auth",
            "token": "https://oauth2.googleapis.com/token",
            "jwks": "https://www.googleapis.com/oauth2/v3/certs",
            "issuers": {"https://accounts.google.com", "accounts.google.com"},
        }
    if settings.microsoft_client_id:
        t = settings.microsoft_tenant or "common"
        out["microsoft"] = {
            "label": "Microsoft", "client_id": settings.microsoft_client_id,
            "client_secret": settings.microsoft_client_secret,
            "authorize": f"https://login.microsoftonline.com/{t}/oauth2/v2.0/authorize",
            "token": f"https://login.microsoftonline.com/{t}/oauth2/v2.0/token",
            "jwks": f"https://login.microsoftonline.com/{t}/discovery/v2.0/keys",
            "issuers": None,  # checked against the token's tenant id below
        }
    return out


def _provider(name: str) -> Dict[str, Any]:
    p = providers().get(name)
    if p is None:
        raise HTTPException(status_code=404, detail="This sign-in method is not available.")
    return p


def _redirect_uri(name: str) -> str:
    return f"{settings.public_base_url}/api/auth/oauth/{name}/callback"


def _app_redirect(**params: str) -> RedirectResponse:
    return RedirectResponse(f"{settings.public_base_url}/?{urlencode(params)}", status_code=302)


@router.get("/providers")
def list_providers():
    return {"providers": [{"id": k, "label": v["label"]} for k, v in providers().items()]}


@router.get("/{name}/start")
def start(name: str, request: Request):
    p = _provider(name)
    _rate_limit(f"oauth:{request.client.host if request.client else '-'}")
    state, nonce, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    with db.engine.begin() as c:
        c.execute(delete(OS).where(OS.c.expires_at < _now()))
        c.execute(insert(OS).values(id=state, kind="state", data={"provider": name, "nonce": nonce, "verifier": verifier},
                                    expires_at=_now() + timedelta(minutes=10)))
    params = {"client_id": p["client_id"], "response_type": "code", "redirect_uri": _redirect_uri(name),
              "scope": "openid email profile", "state": state, "nonce": nonce, "code_challenge": challenge,
              "code_challenge_method": "S256", "prompt": "select_account"}
    return RedirectResponse(f"{p['authorize']}?{urlencode(params)}", status_code=302)


def _take(kind: str, key: str) -> Optional[Dict[str, Any]]:
    """Read and delete a one-time record."""
    with db.engine.begin() as c:
        row = c.execute(select(OS).where(OS.c.id == key, OS.c.kind == kind)).mappings().first()
        if row is None:
            return None
        c.execute(delete(OS).where(OS.c.id == key))
    exp = row["expires_at"] if row["expires_at"].tzinfo else row["expires_at"].replace(tzinfo=timezone.utc)
    return dict(row["data"]) if exp > _now() else None


def _jwk(p: Dict[str, Any], kid: str):
    keys = _JWKS_CACHE.get(p["jwks"])
    if keys is None or kid not in keys:
        with httpx.Client(transport=TRANSPORT, timeout=10) as c:
            r = c.get(p["jwks"])
        r.raise_for_status()
        keys = {k["kid"]: k for k in r.json().get("keys", []) if k.get("kid")}
        _JWKS_CACHE[p["jwks"]] = keys
    if kid not in keys:
        raise HTTPException(status_code=401, detail="Unknown signing key")
    return jwt.PyJWK(keys[kid]).key


def verify_id_token(name: str, p: Dict[str, Any], id_token: str, nonce: str) -> Dict[str, Any]:
    try:
        header = jwt.get_unverified_header(id_token)
        if header.get("alg") != "RS256":
            raise HTTPException(status_code=401, detail="Unexpected token algorithm")
        claims = jwt.decode(id_token, _jwk(p, header.get("kid", "")), algorithms=["RS256"], audience=p["client_id"],
                            options={"require": ["exp", "iat", "iss", "sub", "aud"]}, leeway=60)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="The sign-in could not be verified.")
    if name == "microsoft":
        tid = claims.get("tid", "")
        if not re.fullmatch(r"[0-9a-f-]{36}", tid) or claims["iss"] != f"https://login.microsoftonline.com/{tid}/v2.0":
            raise HTTPException(status_code=401, detail="The sign-in could not be verified.")
        if settings.microsoft_tenant not in ("common", "organizations", "consumers", "") and tid != settings.microsoft_tenant:
            raise HTTPException(status_code=401, detail="This Microsoft organisation is not allowed.")
    elif claims["iss"] not in p["issuers"]:
        raise HTTPException(status_code=401, detail="The sign-in could not be verified.")
    if not secrets.compare_digest(str(claims.get("nonce", "")), nonce):
        raise HTTPException(status_code=401, detail="The sign-in could not be verified.")
    return claims


def _sign_in(name: str, claims: Dict[str, Any], request: Request) -> str:
    """Find or create the user for these claims; returns the user id."""
    subject = claims["sub"] if name == "google" else f"{claims.get('tid')}:{claims.get('oid') or claims['sub']}"
    email = (claims.get("email") or (claims.get("preferred_username") if name == "microsoft" else "") or "").strip().lower()
    verified = name == "google" and claims.get("email_verified") is True
    with db.engine.begin() as c:
        uid = c.execute(select(IDN.c.user_id).where(IDN.c.provider == name, IDN.c.subject == subject)).scalar()
        if uid:
            c.execute(update(U).where(U.c.id == uid).values(last_login_at=_now()))
            audit.record("auth.login", user_id=uid, detail={"method": name}, request=request, conn=c)
            return uid
        if not auth.EMAIL_RE.match(email):
            raise HTTPException(status_code=400, detail="Your account has no e-mail address we can use.")
        existing = c.execute(select(U.c.id).where(U.c.email == email)).scalar()
        if existing and not verified:
            raise HTTPException(status_code=409, detail="An account with this e-mail already exists. "
                                                        "Sign in with your password.")
        if existing:
            uid = existing
            audit.record("auth.link", user_id=uid, detail={"method": name}, request=request, conn=c)
        else:
            uid = str(uuid.uuid4())
            # No usable password: "oauth$" never matches the scrypt format.
            c.execute(insert(U).values(id=uid, email=email, password_hash="oauth$" + secrets.token_hex(16),
                                       language="en", created_at=_now(), last_login_at=_now()))
            ws_id = create_workspace(c, uid, "Personal", personal=True)
            audit.record("auth.signup", user_id=uid, workspace_id=ws_id, detail={"method": name}, request=request, conn=c)
        c.execute(insert(IDN).values(provider=name, subject=subject, user_id=uid, email=email, created_at=_now()))
    return uid


@router.get("/{name}/callback")
def callback(name: str, request: Request, state: str = "", code: str = "", error: str = ""):
    p = _provider(name)
    data = _take("state", state) if state else None
    if data is None or data.get("provider") != name:
        return _app_redirect(login_error="Your sign-in expired. Please try again.")
    if error or not code:
        return _app_redirect(login_error="Sign-in was cancelled.")
    with httpx.Client(transport=TRANSPORT, timeout=15) as c:
        r = c.post(p["token"], data={"grant_type": "authorization_code", "code": code,
                                     "redirect_uri": _redirect_uri(name), "client_id": p["client_id"],
                                     "client_secret": p["client_secret"], "code_verifier": data["verifier"]})
    if r.status_code != 200 or "id_token" not in r.json():
        return _app_redirect(login_error="The sign-in could not be completed.")
    try:
        claims = verify_id_token(name, p, r.json()["id_token"], data["nonce"])
        uid = _sign_in(name, claims, request)
    except HTTPException as e:
        return _app_redirect(login_error=str(e.detail))
    login_code = secrets.token_urlsafe(32)
    with db.engine.begin() as c:
        c.execute(insert(OS).values(id=hashlib.sha256(login_code.encode()).hexdigest(), kind="code",
                                    data={"user_id": uid}, expires_at=_now() + timedelta(minutes=2)))
    return _app_redirect(login_code=login_code)


class ExchangeReq(BaseModel):
    code: str = Field(..., min_length=20, max_length=100)


@router.post("/exchange")
def exchange(req: ExchangeReq, request: Request):
    _rate_limit(f"oauth-exchange:{request.client.host if request.client else '-'}")
    data = _take("code", hashlib.sha256(req.code.encode()).hexdigest())
    if data is None:
        raise HTTPException(status_code=401, detail="This sign-in link has expired. Please sign in again.")
    with db.engine.connect() as c:
        row = c.execute(select(U).where(U.c.id == data["user_id"])).mappings().first()
    if row is None:
        raise HTTPException(status_code=401, detail="Account not found")
    return account._session_response(row)
