"""Read-only client links and comments on dashboards."""
from __future__ import annotations

import hashlib
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, insert, select, update

import audit
import db
import plans
from account import get_project_row
from config import settings
from context import Ctx, editor_ctx, get_ctx
from security import _rate_limit

router = APIRouter(prefix="/api")
S, C, P, W = db.share_links, db.comments, db.projects, db.workspaces
_TOKEN = re.compile(r"^[A-Za-z0-9_-]{20,80}$")


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v: Any) -> Any:
    return db.iso(v)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _aware(v: Optional[datetime]) -> Optional[datetime]:
    return v.replace(tzinfo=timezone.utc) if v is not None and v.tzinfo is None else v


def brand_of(workspace: Dict[str, Any]) -> Dict[str, Any]:
    """Branding shown to clients: the workspace's own when its plan allows it."""
    if workspace and plans.limits(workspace.get("plan"))["white_label"] and workspace.get("brand_name"):
        return {"name": workspace["brand_name"], "accent": workspace.get("brand_accent") or settings.brand_accent,
                "logo_url": workspace.get("brand_logo_url") or "", "white_label": True}
    return {"name": settings.brand_name, "accent": settings.brand_accent, "logo_url": "", "white_label": False}


def public_dashboards(state: Dict[str, Any]) -> Dict[str, Any]:
    """Only what a client needs to see: charts and insights, never raw data or settings."""
    out = {}
    for key, dash in (state.get("dashboards") or {}).items():
        if isinstance(dash, dict) and dash.get("charts"):
            out[key] = {"charts": dash["charts"], "insights": dash.get("insights") or [],
                        "refreshed_at": dash.get("refreshed_at")}
    return out


# ---------------------------------------------------------------------------
# Share links (managed by editors)
# ---------------------------------------------------------------------------
class ShareReq(Body):
    expires_days: Optional[int] = Field(None, ge=1, le=365)
    allow_comments: bool = False


def _share_out(r) -> Dict[str, Any]:
    return {"id": r["id"], "hint": r["token_hint"], "created_at": _iso(r["created_at"]),
            "expires_at": _iso(r["expires_at"]), "views": r["views"], "allow_comments": bool(r["allow_comments"])}


@router.post("/projects/{project_id}/shares")
def create_share(project_id: str, req: ShareReq, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        count = c.execute(select(func.count()).select_from(S).join(P, P.c.id == S.c.project_id)
                          .where(P.c.workspace_id == ctx.workspace_id, S.c.revoked.is_(False))).scalar() or 0
    plans.check_count(ctx.plan, "share_links", count, "client links")
    token = secrets.token_urlsafe(24)
    sid = str(uuid.uuid4())
    row = dict(id=sid, token_hash=_hash(token), token_hint=token[:6], project_id=project_id, created_by=ctx.user_id,
               created_at=_now(), expires_at=_now() + timedelta(days=req.expires_days) if req.expires_days else None,
               revoked=False, views=0, allow_comments=req.allow_comments)
    with db.engine.begin() as c:
        c.execute(insert(S).values(**row))
        audit.record("share.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                     target_id=project_id, detail={"share": sid, "expires_days": req.expires_days},
                     request=ctx.request, conn=c)
    # The token is shown once; only its hash is stored.
    return {**_share_out(row), "url": f"{settings.public_base_url}/share/{token}"}


@router.get("/projects/{project_id}/shares")
def list_shares(project_id: str, ctx: Ctx = Depends(get_ctx)):
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        rows = c.execute(select(S).where(S.c.project_id == project_id, S.c.revoked.is_(False))
                         .order_by(S.c.created_at.desc())).mappings().all()
    return {"shares": [_share_out(r) for r in rows]}


@router.delete("/shares/{share_id}")
def revoke_share(share_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        row = c.execute(select(S.c.project_id).join(P, P.c.id == S.c.project_id)
                        .where(S.c.id == share_id, P.c.workspace_id == ctx.workspace_id)).first()
        if row is None:
            raise HTTPException(status_code=404, detail="Link not found")
        c.execute(update(S).where(S.c.id == share_id).values(revoked=True))
        audit.record("share.revoke", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                     target_id=row[0], detail={"share": share_id}, request=ctx.request, conn=c)
    return {"revoked": True}


# ---------------------------------------------------------------------------
# Public share page
# ---------------------------------------------------------------------------
def _open_share(token: str, count_view: bool = False):
    if not _TOKEN.match(token or ""):
        raise HTTPException(status_code=404, detail="This link is invalid or has expired.")
    with db.engine.begin() as c:
        share = c.execute(select(S).where(S.c.token_hash == _hash(token), S.c.revoked.is_(False))).mappings().first()
        exp = _aware(share["expires_at"]) if share else None
        if share is None or (exp and exp < _now()):
            raise HTTPException(status_code=404, detail="This link is invalid or has expired.")
        project = c.execute(select(P).where(P.c.id == share["project_id"])).mappings().first()
        ws = c.execute(select(W).where(W.c.id == project["workspace_id"])).mappings().first()
        if count_view:
            c.execute(update(S).where(S.c.id == share["id"]).values(views=S.c.views + 1))
    return share, project, dict(ws) if ws else {}


@router.get("/share/{token}")
def view_share(token: str, request: Request):
    _rate_limit(f"share:{request.client.host if request.client else '-'}")
    share, project, ws = _open_share(token, count_view=True)
    state = project["state"] or {}
    out = {"name": project["name"], "updated_at": _iso(project["updated_at"]),
           "refreshed_at": state.get("lastRefreshedAt"), "dashboards": public_dashboards(state),
           "brand": brand_of(ws), "allow_comments": bool(share["allow_comments"]), "comments": []}
    if share["allow_comments"]:
        with db.engine.connect() as c:
            rows = c.execute(select(C.c.id, C.c.chart_id, C.c.body, C.c.author_name, C.c.created_at, C.c.resolved)
                             .where(C.c.project_id == project["id"]).order_by(C.c.created_at)).mappings().all()
        out["comments"] = [{**r, "created_at": _iso(r["created_at"])} for r in rows]
    return out


class GuestComment(Body):
    author_name: str = Field(..., min_length=1, max_length=80)
    body: str = Field(..., min_length=1, max_length=2000)
    chart_id: Optional[str] = Field(None, max_length=80)


@router.post("/share/{token}/comments")
def guest_comment(token: str, req: GuestComment, request: Request):
    _rate_limit(f"share-comment:{request.client.host if request.client else '-'}")
    share, project, ws = _open_share(token)
    if not share["allow_comments"]:
        raise HTTPException(status_code=403, detail="Comments are turned off for this link.")
    cid = str(uuid.uuid4())
    with db.engine.begin() as c:
        c.execute(insert(C).values(id=cid, project_id=project["id"], chart_id=req.chart_id or None, user_id=None,
                                   author_name=f"{req.author_name.strip()} (guest)", body=req.body.strip(),
                                   resolved=False, created_at=_now()))
    return {"id": cid}


# ---------------------------------------------------------------------------
# Comments for workspace members (viewers can comment too)
# ---------------------------------------------------------------------------
class CommentReq(Body):
    body: str = Field(..., min_length=1, max_length=4000)
    chart_id: Optional[str] = Field(None, max_length=80)


@router.get("/projects/{project_id}/comments")
def list_comments(project_id: str, ctx: Ctx = Depends(get_ctx)):
    U = db.users
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        rows = c.execute(select(C, U.c.email.label("author_email")).select_from(C.outerjoin(U, U.c.id == C.c.user_id))
                         .where(C.c.project_id == project_id).order_by(C.c.created_at)).mappings().all()
    return {"comments": [{"id": r["id"], "chart_id": r["chart_id"], "body": r["body"], "resolved": bool(r["resolved"]),
                          "author": r["author_email"] or r["author_name"] or "Deleted user",
                          "mine": r["user_id"] == ctx.user_id, "created_at": _iso(r["created_at"])} for r in rows]}


@router.post("/projects/{project_id}/comments")
def add_comment(project_id: str, req: CommentReq, ctx: Ctx = Depends(get_ctx)):
    with db.engine.begin() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        cid = str(uuid.uuid4())
        c.execute(insert(C).values(id=cid, project_id=project_id, chart_id=req.chart_id or None, user_id=ctx.user_id,
                                   body=req.body.strip(), resolved=False, created_at=_now()))
    return {"id": cid}


class CommentPatch(Body):
    resolved: Optional[bool] = None
    body: Optional[str] = Field(None, min_length=1, max_length=4000)


def _comment(c, comment_id: str, ctx: Ctx):
    row = c.execute(select(C, P.c.workspace_id).join(P, P.c.id == C.c.project_id)
                    .where(C.c.id == comment_id, P.c.workspace_id == ctx.workspace_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    return row


@router.put("/comments/{comment_id}")
def edit_comment(comment_id: str, req: CommentPatch, ctx: Ctx = Depends(get_ctx)):
    with db.engine.begin() as c:
        row = _comment(c, comment_id, ctx)
        values: Dict[str, Any] = {}
        if req.body is not None:
            if row["user_id"] != ctx.user_id:
                raise HTTPException(status_code=403, detail="You can only edit your own comments.")
            values["body"] = req.body.strip()
        if req.resolved is not None:
            if row["user_id"] != ctx.user_id:
                ctx.require("editor")
            values["resolved"] = req.resolved
        if values:
            c.execute(update(C).where(C.c.id == comment_id).values(**values))
    return {"id": comment_id, **values}


@router.delete("/comments/{comment_id}")
def delete_comment(comment_id: str, ctx: Ctx = Depends(get_ctx)):
    with db.engine.begin() as c:
        row = _comment(c, comment_id, ctx)
        if row["user_id"] != ctx.user_id:
            ctx.require("owner")
        c.execute(delete(C).where(C.c.id == comment_id))
    return {"deleted": True}
