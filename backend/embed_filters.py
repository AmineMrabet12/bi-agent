"""Per-viewer filtering for embedded dashboards (row-level security for clients).

The host site signs a short-lived token (HS256 JWT) with the embed's filter secret:

    jwt.encode({"filters": {"region": "North"}, "exp": now + 600}, FILTER_SECRET, "HS256")

and loads /embed/<id>?t=<token>. Charts are then computed from the project's data
with those filters added, so a viewer only ever receives their own numbers.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import jwt
from fastapi import HTTPException
from sqlalchemy import select, update

import crypto
import db
import plans
import storage
from context import membership
from security import Principal
from services import chart_engine
from services.data_processor import convert_numpy_types


def check_link(p: Principal, project_id: Optional[str], filter_columns: List[str],
               table_name: Optional[str]) -> Dict[str, Any]:
    if not project_id:
        if filter_columns:
            raise HTTPException(status_code=400, detail="Save the project first to filter per viewer.")
        return {}
    if not p.is_authenticated:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    ws = membership(p.user_id, p.workspace_hint)
    if ws is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    with db.engine.connect() as c:
        ok = c.execute(select(db.projects.c.id).where(db.projects.c.id == project_id,
                                                      db.projects.c.workspace_id == ws["id"])).scalar()
    if not ok:
        raise HTTPException(status_code=404, detail="Project not found")
    cols = [col.strip() for col in filter_columns if col.strip()]
    if cols:
        plans.check_feature(ws.get("plan"), "filtered_embeds", "Per-viewer filtering")
        snap = storage.load_project_snapshot(project_id)
        if snap is None:
            raise HTTPException(status_code=400, detail="Save the project with its data to filter per viewer.")
        from services.refresh import table_frames

        df = table_frames(snap, table_name or "default")
        missing = [col for col in cols if col not in df.columns]
        if missing:
            raise HTTPException(status_code=400, detail=f"Unknown column(s): {', '.join(missing)}")
    return {"project_id": project_id, "filter_columns": cols, "table_key": table_name or "default"}


def save_link(embed_id: str, link: Dict[str, Any]) -> Optional[str]:
    """Store the project link; returns a new filter secret when one is created."""
    E = db.embeds
    values: Dict[str, Any] = {"project_id": link.get("project_id"), "table_key": link.get("table_key"),
                              "filter_columns": link.get("filter_columns") or None}
    new_secret = None
    with db.engine.begin() as c:
        current = c.execute(select(E.c.filter_secret).where(E.c.id == embed_id)).scalar()
        if link.get("filter_columns") and not current:
            new_secret = "fs_" + secrets.token_urlsafe(32)
            values["filter_secret"] = crypto.encrypt(new_secret)
        if not link.get("filter_columns"):
            values["filter_secret"] = None
        c.execute(update(E).where(E.c.id == embed_id).values(**values))
    return new_secret


def rotate_secret(embed_id: str, owner: str) -> str:
    E = db.embeds
    with db.engine.begin() as c:
        row = c.execute(select(E.c.filter_columns).where(E.c.id == embed_id, E.c.owner == owner,
                                                         E.c.revoked.is_(False))).first()
        if row is None or not row[0]:
            raise HTTPException(status_code=404, detail="Embed not found")
        new_secret = "fs_" + secrets.token_urlsafe(32)
        c.execute(update(E).where(E.c.id == embed_id).values(filter_secret=crypto.encrypt(new_secret)))
    return new_secret


def _row(embed_id: str) -> Dict[str, Any]:
    E = db.embeds
    with db.engine.connect() as c:
        return dict(c.execute(select(E.c.project_id, E.c.table_key, E.c.filter_secret, E.c.filter_columns)
                              .where(E.c.id == embed_id)).mappings().first() or {})


def filtered_charts(embed: Dict[str, Any], token: Optional[str]) -> List[Dict[str, Any]]:
    extra = _row(embed["id"])
    if not token:
        raise HTTPException(status_code=401, detail="This dashboard needs a viewer token.")
    try:
        claims = jwt.decode(token, crypto.decrypt(extra["filter_secret"]), algorithms=["HS256"],
                            options={"require": ["exp"]}, leeway=30)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="The viewer token is invalid or has expired.")
    wanted = claims.get("filters")
    allowed = set(extra.get("filter_columns") or [])
    if not isinstance(wanted, dict) or set(wanted) != allowed:
        # Every configured column must be pinned, so a token can't widen what a viewer sees.
        raise HTTPException(status_code=403, detail="The viewer token must set every filter column.")
    snap = storage.load_project_snapshot(extra["project_id"])
    if snap is None:
        raise HTTPException(status_code=404, detail="Dashboard data is not available.")
    from services.refresh import table_frames

    df = table_frames(snap, extra.get("table_key") or "default")
    filters = []
    for col, val in wanted.items():
        vals = val if isinstance(val, list) else [val]
        vals = [str(v) for v in vals][:100]
        if not vals or any("," in v for v in vals):
            raise HTTPException(status_code=400, detail="Invalid filter value.")
        filters.append({"column": col, "op": "in", "value": ",".join(vals)})
    specs = [{**{k: v for k, v in ch.items() if k != "data"}, "filters": (ch.get("filters") or []) + filters}
             for ch in embed["payload"].get("charts", [])]
    charts, _ = chart_engine.compute_charts(df, specs)
    return convert_numpy_types(charts)


def brand_for_embed(embed: Dict[str, Any]) -> Dict[str, Any]:
    from sharing import brand_of

    project_id = _row(embed["id"]).get("project_id")
    ws: Dict[str, Any] = {}
    if project_id:
        with db.engine.connect() as c:
            ws = dict(c.execute(select(db.workspaces).join(db.projects, db.projects.c.workspace_id == db.workspaces.c.id)
                                .where(db.projects.c.id == project_id)).mappings().first() or {})
    return brand_of(ws)
