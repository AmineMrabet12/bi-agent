"""Account endpoints: sign-up / sign-in, saved projects and saved cleaning rules."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, insert, select, update
from sqlalchemy.exc import IntegrityError

import auth
import db
from config import settings
from security import Principal, _rate_limit, get_principal

router = APIRouter(prefix="/api")


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v: Any) -> Optional[str]:
    return v.isoformat() if isinstance(v, datetime) else v


def _ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def require_user(p: Principal = Depends(get_principal)) -> Principal:
    if not p.is_authenticated:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return p


def _public_user(row) -> Dict[str, Any]:
    return {"id": row["id"], "email": row["email"], "phone": row["phone"], "language": row["language"],
            "created_at": _iso(row["created_at"])}


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
class SignupReq(Body):
    email: str = Field(..., max_length=320)
    password: str = Field(..., max_length=256)
    phone: Optional[str] = Field(None, max_length=32)
    language: Literal["en", "fr"] = "en"


class LoginReq(Body):
    email: str = Field(..., max_length=320)
    password: str = Field(..., max_length=256)


def _session_response(row) -> Dict[str, Any]:
    return {**auth.issue_token(row["id"], row["email"]), "user": _public_user(row)}


@router.post("/auth/signup")
def signup(req: SignupReq, request: Request):
    _rate_limit(f"signup:{_ip(request)}")
    email = req.email.strip().lower()
    if not auth.EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid e-mail address.")
    problems = auth.password_problems(req.password)
    if problems:
        raise HTTPException(status_code=400, detail="Password needs " + ", ".join(problems) + ".")
    phone = (req.phone or "").strip() or None
    row = {"id": str(uuid.uuid4()), "email": email, "password_hash": auth.hash_password(req.password),
           "phone": phone, "language": req.language, "created_at": _now(), "last_login_at": _now()}
    try:
        with db.engine.begin() as c:
            c.execute(insert(db.users).values(**row))
    except IntegrityError:
        raise HTTPException(status_code=409, detail="An account with this e-mail already exists. Sign in instead.")
    return _session_response(row)


@router.post("/auth/login")
def login(req: LoginReq, request: Request):
    email, ip = req.email.strip().lower(), _ip(request)
    auth.check_throttle(email, ip)
    with db.engine.connect() as c:
        row = c.execute(select(db.users).where(db.users.c.email == email)).mappings().first()
    if row is None:
        auth.burn_time(req.password)
    if row is None or not auth.verify_password(req.password, row["password_hash"]):
        auth.record_failure(email, ip)
        raise HTTPException(status_code=401, detail="Wrong e-mail or password.")
    auth.clear_failures(email, ip)
    with db.engine.begin() as c:
        c.execute(update(db.users).where(db.users.c.id == row["id"]).values(last_login_at=_now()))
    return _session_response(row)


def _user_id(p: Principal) -> str:
    return p.user_id  # type: ignore[return-value]


@router.get("/auth/me")
def me(p: Principal = Depends(require_user)):
    with db.engine.connect() as c:
        row = c.execute(select(db.users).where(db.users.c.id == _user_id(p))).mappings().first()
    if row is None:  # account deleted while a token was still valid
        raise HTTPException(status_code=401, detail="Your session has expired. Please sign in again.")
    return {"user": _public_user(row)}


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------
P = db.projects


class ProjectReq(Body):
    name: str = Field(..., min_length=1, max_length=200)
    state: Dict[str, Any]


class ProjectPatch(Body):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    state: Optional[Dict[str, Any]] = None


def _check_size(request: Request) -> None:
    length = int(request.headers.get("content-length") or 0)
    if length > settings.max_project_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"This project is larger than {settings.max_project_mb} MB.")


def _project_out(r, with_state: bool) -> Dict[str, Any]:
    out = {"id": r["id"], "name": r["name"], "created_at": _iso(r["created_at"]), "updated_at": _iso(r["updated_at"])}
    if with_state:
        out["state"] = r["state"]
    else:
        out["steps"] = r["steps"]
    return out


@router.get("/projects")
def list_projects(p: Principal = Depends(require_user)):
    # Only the pipeline steps are read for the list, not whole snapshots.
    with db.engine.connect() as c:
        rows = c.execute(
            select(P.c.id, P.c.name, P.c.created_at, P.c.updated_at, P.c.state["steps"].label("steps"))
            .where(P.c.user_id == _user_id(p)).order_by(P.c.updated_at.desc())
        ).mappings().all()
    return {"projects": [_project_out(r, False) for r in rows]}


def _get_owned(c, project_id: str, user_id: str):
    try:
        uuid.UUID(project_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Project not found")
    row = c.execute(select(P).where(P.c.id == project_id, P.c.user_id == user_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return row


@router.get("/projects/{project_id}")
def get_project(project_id: str, p: Principal = Depends(require_user)):
    with db.engine.connect() as c:
        return _project_out(_get_owned(c, project_id, _user_id(p)), True)


@router.post("/projects")
def create_project(req: ProjectReq, request: Request, p: Principal = Depends(require_user)):
    _check_size(request)
    now = _now()
    row = {"id": str(uuid.uuid4()), "user_id": _user_id(p), "name": req.name.strip(), "state": req.state,
           "created_at": now, "updated_at": now}
    with db.engine.begin() as c:
        c.execute(insert(P).values(**row))
    return {"id": row["id"], "name": row["name"], "created_at": _iso(now), "updated_at": _iso(now)}


@router.put("/projects/{project_id}")
def update_project(project_id: str, req: ProjectPatch, request: Request, p: Principal = Depends(require_user)):
    _check_size(request)
    values: Dict[str, Any] = {"updated_at": _now()}
    if req.name is not None:
        values["name"] = req.name.strip()
    if req.state is not None:
        values["state"] = req.state
    with db.engine.begin() as c:
        _get_owned(c, project_id, _user_id(p))
        c.execute(update(P).where(P.c.id == project_id).values(**values))
    return {"id": project_id, "updated_at": _iso(values["updated_at"])}


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, p: Principal = Depends(require_user)):
    with db.engine.begin() as c:
        _get_owned(c, project_id, _user_id(p))
        c.execute(delete(P).where(P.c.id == project_id))
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Saved cleaning rules (re-applied when the same file is imported again)
# ---------------------------------------------------------------------------
C = db.cleaning_configs


class CleaningConfigReq(Body):
    file_name: str = Field(..., min_length=1, max_length=255)
    cleaning_steps: List[Dict[str, Any]] = Field(..., max_length=200)


@router.get("/cleaning-configs")
def get_cleaning_config(file_name: str, p: Principal = Depends(require_user)):
    with db.engine.connect() as c:
        steps = c.execute(
            select(C.c.cleaning_steps).where(C.c.user_id == _user_id(p), C.c.file_name == file_name)
        ).scalar()
    return {"file_name": file_name, "cleaning_steps": steps}


@router.put("/cleaning-configs")
def save_cleaning_config(req: CleaningConfigReq, p: Principal = Depends(require_user)):
    uid = _user_id(p)
    where = (C.c.user_id == uid) & (C.c.file_name == req.file_name)
    with db.engine.begin() as c:
        if not c.execute(update(C).where(where).values(cleaning_steps=req.cleaning_steps, updated_at=_now())).rowcount:
            c.execute(insert(C).values(user_id=uid, file_name=req.file_name,
                                       cleaning_steps=req.cleaning_steps, updated_at=_now()))
    return {"saved": True}
