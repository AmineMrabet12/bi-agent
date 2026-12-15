"""Account endpoints: sign-up / sign-in, saved projects and saved cleaning rules."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError

import audit
import auth
import db
import plans
import storage
from config import settings
from context import Ctx, editor_ctx, get_ctx
from security import Principal, _rate_limit, get_principal
from workspaces import create_workspace

router = APIRouter(prefix="/api")


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v: Any) -> Optional[str]:
    return db.iso(v)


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
            ws_id = create_workspace(c, row["id"], "Personal", personal=True)
            audit.record("auth.signup", user_id=row["id"], workspace_id=ws_id, request=request, conn=c)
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
        audit.record("auth.login", user_id=row["id"], request=request, conn=c)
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
# Projects (scoped to the active workspace)
# ---------------------------------------------------------------------------
P, V = db.projects, db.project_versions
MAX_VERSIONS = 30


class ProjectReq(Body):
    name: str = Field(..., min_length=1, max_length=200)
    state: Dict[str, Any]
    # Live analysis session whose data becomes the project's snapshot.
    session_id: Optional[str] = None
    data_source_id: Optional[str] = None


class ProjectPatch(Body):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    state: Optional[Dict[str, Any]] = None
    session_id: Optional[str] = None
    label: Optional[str] = Field(None, max_length=120)
    data_source_id: Optional[str] = None  # "" unlinks


def _check_size(request: Request) -> None:
    length = int(request.headers.get("content-length") or 0)
    if length > settings.max_project_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"This project is larger than {settings.max_project_mb} MB.")


def _project_out(r, with_state: bool) -> Dict[str, Any]:
    out = {"id": r["id"], "name": r["name"], "created_at": _iso(r["created_at"]), "updated_at": _iso(r["updated_at"]),
           "has_snapshot": bool(r.get("has_snapshot")), "data_source_id": r.get("data_source_id")}
    if with_state:
        out["state"] = r["state"]
    else:
        out["steps"] = r["steps"]
    return out


@router.get("/projects")
def list_projects(ctx: Ctx = Depends(get_ctx)):
    # Only the pipeline steps are read for the list, not whole snapshots.
    with db.engine.connect() as c:
        rows = c.execute(
            select(P.c.id, P.c.name, P.c.created_at, P.c.updated_at, P.c.has_snapshot, P.c.data_source_id,
                   P.c.state["steps"].label("steps"))
            .where(P.c.workspace_id == ctx.workspace_id).order_by(P.c.updated_at.desc())
        ).mappings().all()
    return {"projects": [_project_out(r, False) for r in rows]}


def get_project_row(c, project_id: str, workspace_id: str):
    try:
        uuid.UUID(project_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Project not found")
    row = c.execute(select(P).where(P.c.id == project_id, P.c.workspace_id == workspace_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return row


@router.get("/projects/{project_id}")
def get_project(project_id: str, ctx: Ctx = Depends(get_ctx)):
    with db.engine.connect() as c:
        return _project_out(get_project_row(c, project_id, ctx.workspace_id), True)


def _snapshot(project_id: str, session_id: Optional[str], ctx: Ctx) -> bool:
    if not session_id:
        return False
    try:
        s = storage.sessions.get(session_id, ctx.principal.owner)
    except HTTPException:
        return False  # the session expired: keep the previous snapshot
    storage.save_project_snapshot(project_id, s)
    return True


def _check_source(c, source_id: Optional[str], workspace_id: str) -> Optional[str]:
    if not source_id:
        return None
    ok = c.execute(select(db.data_sources.c.id).where(db.data_sources.c.id == source_id,
                                                      db.data_sources.c.workspace_id == workspace_id)).scalar()
    if not ok:
        raise HTTPException(status_code=404, detail="Data source not found")
    return source_id


def _keep_version(c, row, user_id: str, label: Optional[str] = None) -> None:
    c.execute(insert(V).values(id=str(uuid.uuid4()), project_id=row["id"], name=row["name"], state=row["state"],
                               created_by=user_id, created_at=_now(), label=label))
    old = c.execute(select(V.c.id).where(V.c.project_id == row["id"]).order_by(V.c.created_at.desc())
                    .offset(MAX_VERSIONS)).scalars().all()
    if old:
        c.execute(delete(V).where(V.c.id.in_(old)))


@router.post("/projects")
def create_project(req: ProjectReq, request: Request, ctx: Ctx = Depends(editor_ctx)):
    _check_size(request)
    with db.engine.connect() as c:
        count = c.execute(select(func.count()).select_from(P).where(P.c.workspace_id == ctx.workspace_id)).scalar() or 0
    plans.check_count(ctx.plan, "projects", count, "projects")
    now = _now()
    row = {"id": str(uuid.uuid4()), "user_id": ctx.user_id, "workspace_id": ctx.workspace_id,
           "name": req.name.strip(), "state": req.state, "created_at": now, "updated_at": now, "has_snapshot": False}
    with db.engine.begin() as c:
        row["data_source_id"] = _check_source(c, req.data_source_id, ctx.workspace_id)
        c.execute(insert(P).values(**row))
    if _snapshot(row["id"], req.session_id, ctx):
        with db.engine.begin() as c:
            c.execute(update(P).where(P.c.id == row["id"]).values(has_snapshot=True))
        row["has_snapshot"] = True
    audit.record("project.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                 target_id=row["id"], detail={"name": row["name"]}, request=request)
    return {"id": row["id"], "name": row["name"], "created_at": _iso(now), "updated_at": _iso(now),
            "has_snapshot": row["has_snapshot"]}


@router.put("/projects/{project_id}")
def update_project(project_id: str, req: ProjectPatch, request: Request, ctx: Ctx = Depends(editor_ctx)):
    _check_size(request)
    values: Dict[str, Any] = {"updated_at": _now()}
    if req.name is not None:
        values["name"] = req.name.strip()
    if req.state is not None:
        values["state"] = req.state
    with db.engine.begin() as c:
        row = get_project_row(c, project_id, ctx.workspace_id)
        if req.data_source_id is not None:
            values["data_source_id"] = _check_source(c, req.data_source_id, ctx.workspace_id)
        if req.state is not None:
            _keep_version(c, row, ctx.user_id, req.label)
        c.execute(update(P).where(P.c.id == project_id).values(**values))
    if _snapshot(project_id, req.session_id, ctx):
        with db.engine.begin() as c:
            c.execute(update(P).where(P.c.id == project_id).values(has_snapshot=True))
    audit.record("project.update", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                 target_id=project_id, detail={"fields": sorted(k for k in values if k != "updated_at")},
                 request=request)
    return {"id": project_id, "updated_at": _iso(values["updated_at"])}


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, request: Request, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        row = get_project_row(c, project_id, ctx.workspace_id)
        c.execute(delete(P).where(P.c.id == project_id))
    storage.delete_project_snapshot(project_id)
    audit.record("project.delete", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                 target_id=project_id, detail={"name": row["name"]}, request=request)
    return {"deleted": True}


@router.post("/projects/{project_id}/session")
def open_project_data(project_id: str, ctx: Ctx = Depends(get_ctx)):
    """Load the project's saved data into a new analysis session (no re-import needed)."""
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
    s = storage.session_from_snapshot(project_id, ctx.principal.owner)
    if s is None:
        raise HTTPException(status_code=404, detail="This project has no saved data. Import the file again.")
    from services.data_processor import DataProcessor, records

    proc = DataProcessor()
    tables = {}
    for key in s.table_order:
        df = s.tables[key]
        name = None if key == storage.MAIN_TABLE else key
        entry = {"summary": proc.get_data_summary(df), "sample_data": records(df, 5),
                 "columns": [str(col) for col in df.columns], "shape": [int(x) for x in df.shape]}
        if key in s.cleaned:
            entry["cleaned_summary"] = proc.get_data_summary(s.cleaned[key])
        tables[name or "__main__"] = entry
    return {"session_id": s.id, "is_multi_table": s.is_multi_table,
            "table_names": [k for k in s.table_order if k != storage.MAIN_TABLE], "tables": tables}


# -- version history ----------------------------------------------------------
@router.get("/projects/{project_id}/versions")
def list_versions(project_id: str, ctx: Ctx = Depends(get_ctx)):
    U = db.users
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        rows = c.execute(
            select(V.c.id, V.c.name, V.c.label, V.c.created_at, U.c.email.label("author"),
                   V.c.state["steps"].label("steps"))
            .select_from(V.outerjoin(U, U.c.id == V.c.created_by))
            .where(V.c.project_id == project_id).order_by(V.c.created_at.desc())
        ).mappings().all()
    return {"versions": [{**r, "created_at": _iso(r["created_at"])} for r in rows]}


@router.post("/projects/{project_id}/versions/{version_id}/restore")
def restore_version(project_id: str, version_id: str, request: Request, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        row = get_project_row(c, project_id, ctx.workspace_id)
        ver = c.execute(select(V).where(V.c.id == version_id, V.c.project_id == project_id)).mappings().first()
        if ver is None:
            raise HTTPException(status_code=404, detail="Version not found")
        _keep_version(c, row, ctx.user_id, "Before restore")
        c.execute(update(P).where(P.c.id == project_id).values(state=ver["state"], name=ver["name"], updated_at=_now()))
    audit.record("project.restore", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                 target_id=project_id, detail={"version": version_id}, request=request)
    return {"restored": True, "state": ver["state"], "name": ver["name"]}


# ---------------------------------------------------------------------------
# Account: data export and deletion (GDPR)
# ---------------------------------------------------------------------------
@router.get("/account/export")
def export_account(request: Request, p: Principal = Depends(require_user)):
    uid = _user_id(p)
    M = db.workspace_members
    with db.engine.connect() as c:
        user = c.execute(select(db.users).where(db.users.c.id == uid)).mappings().first()
        memberships = c.execute(select(db.workspaces.c.id, db.workspaces.c.name, M.c.role)
                                .join(M, M.c.workspace_id == db.workspaces.c.id).where(M.c.user_id == uid)).mappings().all()
        own_projects = c.execute(select(P.c.id, P.c.name, P.c.workspace_id, P.c.state, P.c.created_at, P.c.updated_at)
                                 .where(P.c.user_id == uid)).mappings().all()
        my_comments = c.execute(select(db.comments.c.project_id, db.comments.c.chart_id, db.comments.c.body,
                                       db.comments.c.created_at).where(db.comments.c.user_id == uid)).mappings().all()
        cleaning = c.execute(select(C.c.file_name, C.c.cleaning_steps, C.c.updated_at).where(C.c.user_id == uid)).mappings().all()
        activity = c.execute(select(db.audit_log.c.action, db.audit_log.c.target_type, db.audit_log.c.target_id,
                                    db.audit_log.c.ip, db.audit_log.c.created_at)
                             .where(db.audit_log.c.user_id == uid).order_by(db.audit_log.c.id.desc()).limit(5000)).mappings().all()
        identities = c.execute(select(db.identities.c.provider, db.identities.c.email, db.identities.c.created_at)
                               .where(db.identities.c.user_id == uid)).mappings().all()

    def rows(rs):
        return [{k: _iso(v) for k, v in dict(r).items()} for r in rs]

    audit.record("account.export", user_id=uid, request=request)
    return {
        "exported_at": _iso(_now()),
        "user": _public_user(user),
        "sign_in_methods": rows(identities),
        "workspaces": rows(memberships),
        "projects_created": rows(own_projects),
        "comments": rows(my_comments),
        "saved_cleaning_rules": rows(cleaning),
        "activity": rows(activity),
    }


class DeleteAccountReq(Body):
    password: Optional[str] = Field(None, max_length=256)
    confirm: str = Field(..., max_length=20)


@router.post("/account/delete")
def delete_account(req: DeleteAccountReq, request: Request, p: Principal = Depends(require_user)):
    uid = _user_id(p)
    if req.confirm != "DELETE":
        raise HTTPException(status_code=400, detail='Type DELETE to confirm.')
    M, W = db.workspace_members, db.workspaces
    with db.engine.connect() as c:
        user = c.execute(select(db.users).where(db.users.c.id == uid)).mappings().first()
    if user is None:
        raise HTTPException(status_code=404, detail="Account not found")
    if user["password_hash"].startswith("scrypt$") and not auth.verify_password(req.password or "", user["password_hash"]):
        raise HTTPException(status_code=403, detail="Wrong password.")
    removed_projects = []
    with db.engine.begin() as c:
        for ws_id, role in c.execute(select(M.c.workspace_id, M.c.role).where(M.c.user_id == uid)).all():
            others = c.execute(select(func.count()).select_from(M).where(M.c.workspace_id == ws_id, M.c.user_id != uid)).scalar() or 0
            owners = c.execute(select(func.count()).select_from(M).where(
                M.c.workspace_id == ws_id, M.c.role == "owner", M.c.user_id != uid)).scalar() or 0
            ws = c.execute(select(W).where(W.c.id == ws_id)).mappings().first()
            if others == 0:
                if ws and ws["subscription_status"] in ("active", "trialing", "past_due"):
                    raise HTTPException(status_code=400, detail=f"Cancel the subscription of “{ws['name']}” first.")
                removed_projects += [r[0] for r in c.execute(select(P.c.id).where(P.c.workspace_id == ws_id))]
                c.execute(delete(W).where(W.c.id == ws_id))
            else:
                # Longest-standing remaining member: inherits ownership if needed, and the
                # projects this user created (projects.user_id cascades on user deletion).
                heir = c.execute(select(M.c.user_id).where(M.c.workspace_id == ws_id, M.c.user_id != uid)
                                 .order_by((M.c.role == "owner").desc(), M.c.created_at).limit(1)).scalar()
                if role == "owner" and owners == 0:
                    c.execute(update(M).where(M.c.workspace_id == ws_id, M.c.user_id == heir).values(role="owner"))
                    c.execute(update(W).where(W.c.id == ws_id).values(owner_id=heir))
                c.execute(update(P).where(P.c.workspace_id == ws_id, P.c.user_id == uid).values(user_id=heir))
        c.execute(delete(db.users).where(db.users.c.id == uid))
        audit.record("account.delete", user_id=None, detail={"user": uid}, request=request, conn=c)
    for pid in removed_projects:
        storage.delete_project_snapshot(pid)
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
