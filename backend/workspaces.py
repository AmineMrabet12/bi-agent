"""Workspaces: teams, roles, invitations, branding and the audit log."""
from __future__ import annotations

import hashlib
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, insert, select, update

import audit
import db
import plans
from config import settings
from context import Ctx, get_ctx, owner_ctx
from security import Principal, get_principal

router = APIRouter(prefix="/api")

W, M, I = db.workspaces, db.workspace_members, db.invitations
Role = Literal["owner", "editor", "viewer"]
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v: Any) -> Any:
    return db.iso(v)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def workspace_out(row: Dict[str, Any], role: Optional[str] = None) -> Dict[str, Any]:
    lim = plans.limits(row.get("plan") or "free")
    return {
        "id": row["id"],
        "name": row["name"],
        "personal": bool(row.get("personal")),
        "role": role,
        "plan": row.get("plan") or "free",
        "plan_label": lim["label"],
        "limits": lim,
        "subscription_status": row.get("subscription_status"),
        "current_period_end": _iso(row.get("current_period_end")),
        "brand": {
            "name": row.get("brand_name") or "",
            "accent": row.get("brand_accent") or "",
            "logo_url": row.get("brand_logo_url") or "",
        },
        "created_at": _iso(row.get("created_at")),
    }


def create_workspace(conn, user_id: str, name: str, personal: bool = False) -> str:
    ws_id = str(uuid.uuid4())
    conn.execute(insert(W).values(id=ws_id, name=name, owner_id=user_id, personal=personal, plan="free",
                                  created_at=_now()))
    conn.execute(insert(M).values(workspace_id=ws_id, user_id=user_id, role="owner", created_at=_now()))
    return ws_id


# ---------------------------------------------------------------------------
# Workspaces
# ---------------------------------------------------------------------------
@router.get("/workspaces")
def list_workspaces(p: Principal = Depends(get_principal)):
    if not p.is_authenticated:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    with db.engine.connect() as c:
        rows = c.execute(
            select(W, M.c.role).join(M, M.c.workspace_id == W.c.id).where(M.c.user_id == p.user_id)
            .order_by(W.c.personal.desc(), W.c.name)
        ).mappings().all()
    return {"workspaces": [workspace_out(dict(r), r["role"]) for r in rows]}


class WorkspaceReq(Body):
    name: str = Field(..., min_length=1, max_length=120)


@router.post("/workspaces")
def new_workspace(req: WorkspaceReq, request: Request, p: Principal = Depends(get_principal)):
    if not p.is_authenticated:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    with db.engine.begin() as c:
        ws_id = create_workspace(c, p.user_id, req.name.strip())  # type: ignore[arg-type]
        audit.record("workspace.create", user_id=p.user_id, workspace_id=ws_id, target_type="workspace",
                     target_id=ws_id, request=request, conn=c)
        row = c.execute(select(W).where(W.c.id == ws_id)).mappings().first()
    return workspace_out(dict(row), "owner")


class WorkspacePatch(Body):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    brand_name: Optional[str] = Field(None, max_length=120)
    brand_accent: Optional[str] = Field(None, max_length=16)
    brand_logo_url: Optional[str] = Field(None, max_length=500)


@router.put("/workspaces/current")
def update_workspace(req: WorkspacePatch, ctx: Ctx = Depends(owner_ctx)):
    values: Dict[str, Any] = {}
    if req.name is not None:
        values["name"] = req.name.strip()
    brand_change = any(v is not None for v in (req.brand_name, req.brand_accent, req.brand_logo_url))
    if brand_change:
        plans.check_feature(ctx.plan, "white_label", "White-label branding")
        if req.brand_accent and not _HEX.match(req.brand_accent):
            raise HTTPException(status_code=400, detail="Brand colour must look like #4f46e5.")
        if req.brand_logo_url and not req.brand_logo_url.startswith("https://"):
            raise HTTPException(status_code=400, detail="The logo must be an https:// address.")
        values.update(brand_name=(req.brand_name or "").strip() or None,
                      brand_accent=req.brand_accent or None, brand_logo_url=req.brand_logo_url or None)
    if values:
        with db.engine.begin() as c:
            c.execute(update(W).where(W.c.id == ctx.workspace_id).values(**values))
            audit.record("workspace.update", user_id=ctx.user_id, workspace_id=ctx.workspace_id,
                         target_type="workspace", target_id=ctx.workspace_id,
                         detail={"fields": sorted(values)}, request=ctx.request, conn=c)
    with db.engine.connect() as c:
        row = c.execute(select(W).where(W.c.id == ctx.workspace_id)).mappings().first()
    return workspace_out(dict(row), ctx.role)


@router.delete("/workspaces/current")
def delete_workspace(ctx: Ctx = Depends(owner_ctx)):
    if ctx.workspace.get("personal"):
        raise HTTPException(status_code=400, detail="Your personal workspace can't be deleted.")
    if ctx.workspace.get("subscription_status") in ("active", "trialing", "past_due"):
        raise HTTPException(status_code=400, detail="Cancel this workspace's subscription first.")
    import storage

    with db.engine.begin() as c:
        project_ids = [r[0] for r in c.execute(select(db.projects.c.id).where(db.projects.c.workspace_id == ctx.workspace_id))]
        c.execute(delete(W).where(W.c.id == ctx.workspace_id))
        audit.record("workspace.delete", user_id=ctx.user_id, workspace_id=ctx.workspace_id,
                     target_type="workspace", target_id=ctx.workspace_id, request=ctx.request, conn=c)
    for pid in project_ids:
        storage.delete_project_snapshot(pid)
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Members
# ---------------------------------------------------------------------------
@router.get("/workspaces/current/members")
def list_members(ctx: Ctx = Depends(get_ctx)):
    U = db.users
    with db.engine.connect() as c:
        rows = c.execute(
            select(U.c.id, U.c.email, M.c.role, M.c.created_at).join(M, M.c.user_id == U.c.id)
            .where(M.c.workspace_id == ctx.workspace_id).order_by(M.c.created_at)
        ).mappings().all()
        invites = []
        if ctx.role == "owner":
            invites = c.execute(
                select(I.c.id, I.c.email, I.c.role, I.c.created_at, I.c.expires_at)
                .where(I.c.workspace_id == ctx.workspace_id, I.c.accepted_at.is_(None), I.c.expires_at > _now())
                .order_by(I.c.created_at.desc())
            ).mappings().all()
    return {
        "members": [{**r, "created_at": _iso(r["created_at"]), "you": r["id"] == ctx.user_id} for r in rows],
        "invitations": [{**r, "created_at": _iso(r["created_at"]), "expires_at": _iso(r["expires_at"])} for r in invites],
    }


class RoleReq(Body):
    role: Role


def _owner_count(c, ws_id: str) -> int:
    return c.execute(select(func.count()).select_from(M).where(M.c.workspace_id == ws_id, M.c.role == "owner")).scalar() or 0


@router.put("/workspaces/current/members/{user_id}")
def change_role(user_id: str, req: RoleReq, ctx: Ctx = Depends(owner_ctx)):
    with db.engine.begin() as c:
        current = c.execute(select(M.c.role).where(M.c.workspace_id == ctx.workspace_id, M.c.user_id == user_id)).scalar()
        if current is None:
            raise HTTPException(status_code=404, detail="Member not found")
        if current == "owner" and req.role != "owner" and _owner_count(c, ctx.workspace_id) <= 1:
            raise HTTPException(status_code=400, detail="A workspace needs at least one owner.")
        c.execute(update(M).where(M.c.workspace_id == ctx.workspace_id, M.c.user_id == user_id).values(role=req.role))
        audit.record("member.role", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="user",
                     target_id=user_id, detail={"from": current, "to": req.role}, request=ctx.request, conn=c)
    return {"user_id": user_id, "role": req.role}


@router.delete("/workspaces/current/members/{user_id}")
def remove_member(user_id: str, ctx: Ctx = Depends(get_ctx)):
    # Owners remove anyone; everyone can leave.
    if user_id != ctx.user_id:
        ctx.require("owner")
    with db.engine.begin() as c:
        current = c.execute(select(M.c.role).where(M.c.workspace_id == ctx.workspace_id, M.c.user_id == user_id)).scalar()
        if current is None:
            raise HTTPException(status_code=404, detail="Member not found")
        if ctx.workspace.get("personal") and user_id == ctx.workspace.get("owner_id"):
            raise HTTPException(status_code=400, detail="You can't leave your personal workspace.")
        if current == "owner" and _owner_count(c, ctx.workspace_id) <= 1:
            raise HTTPException(status_code=400, detail="Make someone else owner before leaving.")
        c.execute(delete(M).where(M.c.workspace_id == ctx.workspace_id, M.c.user_id == user_id))
        audit.record("member.remove", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="user",
                     target_id=user_id, request=ctx.request, conn=c)
    return {"removed": True}


# ---------------------------------------------------------------------------
# Invitations: a link the owner copies (and that is e-mailed when SMTP is set up)
# ---------------------------------------------------------------------------
class InviteReq(Body):
    email: Optional[str] = Field(None, max_length=320)
    role: Role = "editor"


@router.post("/workspaces/current/invitations")
def invite(req: InviteReq, ctx: Ctx = Depends(owner_ctx)):
    if ctx.workspace.get("personal"):
        raise HTTPException(status_code=400, detail="Create a team workspace to invite people.")
    with db.engine.connect() as c:
        members = c.execute(select(func.count()).select_from(M).where(M.c.workspace_id == ctx.workspace_id)).scalar() or 0
        pending = c.execute(select(func.count()).select_from(I).where(
            I.c.workspace_id == ctx.workspace_id, I.c.accepted_at.is_(None), I.c.expires_at > _now())).scalar() or 0
    plans.check_count(ctx.plan, "members", members + pending, "members")
    token = secrets.token_urlsafe(32)
    email = (req.email or "").strip().lower() or None
    inv_id = str(uuid.uuid4())
    with db.engine.begin() as c:
        c.execute(insert(I).values(id=inv_id, token_hash=_hash(token), workspace_id=ctx.workspace_id, email=email,
                                   role=req.role, invited_by=ctx.user_id, created_at=_now(),
                                   expires_at=_now() + timedelta(days=7)))
        audit.record("member.invite", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="invitation",
                     target_id=inv_id, detail={"email": email, "role": req.role}, request=ctx.request, conn=c)
    link = f"{settings.public_base_url}/?invite={token}"
    if email:
        from services import mailer

        mailer.queue(email, f"You're invited to {ctx.workspace['name']} on {settings.brand_name}",
                     mailer.simple_html(f"Join {ctx.workspace['name']}",
                                        f"You have been invited to the workspace “{ctx.workspace['name']}” as {req.role}.",
                                        "Accept invitation", link),
                     workspace_id=ctx.workspace_id)
    return {"id": inv_id, "link": link, "expires_in_days": 7}


@router.delete("/workspaces/current/invitations/{inv_id}")
def revoke_invite(inv_id: str, ctx: Ctx = Depends(owner_ctx)):
    with db.engine.begin() as c:
        n = c.execute(delete(I).where(I.c.id == inv_id, I.c.workspace_id == ctx.workspace_id)).rowcount
    if not n:
        raise HTTPException(status_code=404, detail="Invitation not found")
    return {"revoked": True}


class AcceptReq(Body):
    token: str = Field(..., min_length=10, max_length=200)


@router.post("/invitations/accept")
def accept_invite(req: AcceptReq, request: Request, p: Principal = Depends(get_principal)):
    if not p.is_authenticated:
        raise HTTPException(status_code=401, detail="Sign in or create an account to accept the invitation.")
    with db.engine.begin() as c:
        inv = c.execute(select(I).where(I.c.token_hash == _hash(req.token))).mappings().first()
        if inv is None or inv["accepted_at"] is not None or inv["expires_at"].replace(tzinfo=inv["expires_at"].tzinfo or timezone.utc) < _now():
            raise HTTPException(status_code=404, detail="This invitation is invalid or has expired.")
        if inv["email"] and inv["email"] != (p.email or "").lower():
            raise HTTPException(status_code=403, detail=f"This invitation is for {inv['email']}. Sign in with that address.")
        exists = c.execute(select(M.c.role).where(M.c.workspace_id == inv["workspace_id"], M.c.user_id == p.user_id)).scalar()
        if not exists:
            c.execute(insert(M).values(workspace_id=inv["workspace_id"], user_id=p.user_id, role=inv["role"],
                                       created_at=_now()))
        c.execute(update(I).where(I.c.id == inv["id"]).values(accepted_at=_now(), accepted_by=p.user_id))
        audit.record("member.join", user_id=p.user_id, workspace_id=inv["workspace_id"], target_type="invitation",
                     target_id=inv["id"], detail={"role": inv["role"]}, request=request, conn=c)
        ws = c.execute(select(W).where(W.c.id == inv["workspace_id"])).mappings().first()
    return workspace_out(dict(ws), exists or inv["role"])


# ---------------------------------------------------------------------------
# Audit log
# ---------------------------------------------------------------------------
@router.get("/workspaces/current/audit")
def audit_entries(limit: int = 100, before: Optional[int] = None, ctx: Ctx = Depends(owner_ctx)):
    A, U = db.audit_log, db.users
    q = (select(A.c.id, A.c.action, A.c.target_type, A.c.target_id, A.c.detail, A.c.ip, A.c.created_at,
                U.c.email.label("user_email"))
         .select_from(A.outerjoin(U, U.c.id == A.c.user_id))
         .where(A.c.workspace_id == ctx.workspace_id).order_by(A.c.id.desc()).limit(max(1, min(limit, 500))))
    if before:
        q = q.where(A.c.id < before)
    with db.engine.connect() as c:
        rows = c.execute(q).mappings().all()
    return {"entries": [{**r, "created_at": _iso(r["created_at"])} for r in rows]}
