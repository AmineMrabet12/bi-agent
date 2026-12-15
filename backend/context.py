"""Request context for signed-in users: the active workspace and the caller's role in it.

The frontend sends the active workspace in the X-Workspace-Id header; without it the
user's personal workspace is used.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Optional

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select

import db
from security import Principal, get_principal

ROLE_RANK = {"viewer": 0, "editor": 1, "owner": 2}


@dataclass
class Ctx:
    principal: Principal
    user_id: str
    workspace: Dict[str, Any]
    role: str
    request: Request

    @property
    def workspace_id(self) -> str:
        return self.workspace["id"]

    @property
    def plan(self) -> str:
        return self.workspace.get("plan") or "free"

    def require(self, role: str) -> "Ctx":
        if ROLE_RANK[self.role] < ROLE_RANK[role]:
            raise HTTPException(status_code=403, detail=f"This needs the {role} role in this workspace.")
        return self


def membership(user_id: str, workspace_id: Optional[str]) -> Optional[Dict[str, Any]]:
    W, M = db.workspaces, db.workspace_members
    q = select(W, M.c.role).join(M, M.c.workspace_id == W.c.id).where(M.c.user_id == user_id)
    q = q.where(W.c.id == workspace_id) if workspace_id else q.where(W.c.personal.is_(True))
    with db.engine.connect() as c:
        row = c.execute(q.limit(1)).mappings().first()
        if row is None and not workspace_id:
            # No personal workspace (should not happen after backfill): fall back to any membership.
            row = c.execute(select(W, M.c.role).join(M, M.c.workspace_id == W.c.id)
                            .where(M.c.user_id == user_id).limit(1)).mappings().first()
    return dict(row) if row else None


def get_ctx(request: Request, p: Principal = Depends(get_principal)) -> Ctx:
    if not p.is_authenticated:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    ws_id = (request.headers.get("x-workspace-id") or "").strip() or None
    row = membership(p.user_id, ws_id)  # type: ignore[arg-type]
    if row is None:
        # Same answer whether the workspace exists or not.
        raise HTTPException(status_code=404, detail="Workspace not found.")
    role = row.pop("role")
    return Ctx(principal=p, user_id=p.user_id, workspace=row, role=role, request=request)  # type: ignore[arg-type]


def editor_ctx(ctx: Ctx = Depends(get_ctx)) -> Ctx:
    return ctx.require("editor")


def owner_ctx(ctx: Ctx = Depends(get_ctx)) -> Ctx:
    return ctx.require("owner")
