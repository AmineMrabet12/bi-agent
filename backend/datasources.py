"""Live data sources: connect once, import, refresh on a schedule."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, insert, select, update

import audit
import crypto
import db
import plans
import storage
from context import Ctx, editor_ctx, get_ctx
from services import connectors, refresh
from services.data_processor import DataProcessor, records

router = APIRouter(prefix="/api")
DS = db.data_sources
Schedule = Literal["manual", "hourly", "daily", "weekly"]


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v: Any) -> Any:
    return db.iso(v)


def _out(r) -> Dict[str, Any]:
    spec = connectors.KINDS.get(r["kind"], {})
    return {
        "id": r["id"], "name": r["name"], "kind": r["kind"], "kind_label": spec.get("label", r["kind"]),
        "options": r["options"] or {}, "schedule": r["schedule"],
        # secrets are never sent back; the UI only learns which ones are stored
        "secret_fields": [f["key"] for f in spec.get("secrets", [])],
        "last_run_at": _iso(r["last_run_at"]), "next_run_at": _iso(r["next_run_at"]),
        "last_status": r["last_status"], "last_error": r["last_error"], "last_rows": r["last_rows"],
        "created_at": _iso(r["created_at"]),
    }


def _get(c, source_id: str, ws_id: str):
    row = c.execute(select(DS).where(DS.c.id == source_id, DS.c.workspace_id == ws_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Data source not found")
    return row


def _preview(df) -> Dict[str, Any]:
    return {"rows": int(len(df)), "columns": [str(c) for c in df.columns], "sample": records(df, 5)}


@router.get("/connectors")
def catalog():
    return {"connectors": connectors.CATALOG}


@router.get("/data-sources")
def list_sources(ctx: Ctx = Depends(get_ctx)):
    with db.engine.connect() as c:
        rows = c.execute(select(DS).where(DS.c.workspace_id == ctx.workspace_id).order_by(DS.c.created_at.desc())).mappings().all()
        used = dict(c.execute(select(db.projects.c.data_source_id, func.count())
                              .where(db.projects.c.workspace_id == ctx.workspace_id, db.projects.c.data_source_id.is_not(None))
                              .group_by(db.projects.c.data_source_id)).all())
    return {"data_sources": [{**_out(r), "projects": int(used.get(r["id"], 0))} for r in rows]}


class TestReq(Body):
    kind: str
    secrets: Dict[str, Any] = {}
    options: Dict[str, Any] = {}


@router.post("/data-sources/test")
async def test_source(req: TestReq, ctx: Ctx = Depends(editor_ctx)):
    secrets, options = connectors.validate(req.kind, req.secrets, req.options)
    df = await run_in_threadpool(connectors.fetch, req.kind, secrets, options)
    return _preview(df)


class SourceReq(TestReq):
    name: str = Field(..., min_length=1, max_length=120)
    schedule: Schedule = "manual"


@router.post("/data-sources")
async def create_source(req: SourceReq, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        count = c.execute(select(func.count()).select_from(DS).where(DS.c.workspace_id == ctx.workspace_id)).scalar() or 0
    plans.check_count(ctx.plan, "data_sources", count, "data sources")
    plans.check_refresh(ctx.plan, req.schedule)
    secrets, options = connectors.validate(req.kind, req.secrets, req.options)
    df = await run_in_threadpool(connectors.fetch, req.kind, secrets, options)  # proves the connection works
    sid = str(uuid.uuid4())
    now = _now()
    with db.engine.begin() as c:
        c.execute(insert(DS).values(id=sid, workspace_id=ctx.workspace_id, created_by=ctx.user_id, name=req.name.strip(),
                                    kind=req.kind, config=crypto.encrypt(secrets), options=options, schedule=req.schedule,
                                    next_run_at=refresh.next_run(req.schedule, now), last_run_at=now, last_status="ok",
                                    last_rows=int(len(df)), created_at=now))
        audit.record("source.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="data_source",
                     target_id=sid, detail={"kind": req.kind, "name": req.name}, request=ctx.request, conn=c)
        row = c.execute(select(DS).where(DS.c.id == sid)).mappings().first()
    return {**_out(row), "preview": _preview(df)}


class SourcePatch(Body):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    secrets: Optional[Dict[str, Any]] = None  # empty values keep what is stored
    options: Optional[Dict[str, Any]] = None
    schedule: Optional[Schedule] = None


@router.put("/data-sources/{source_id}")
async def update_source(source_id: str, req: SourcePatch, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        row = _get(c, source_id, ctx.workspace_id)
    values: Dict[str, Any] = {}
    if req.name is not None:
        values["name"] = req.name.strip()
    if req.schedule is not None:
        plans.check_refresh(ctx.plan, req.schedule)
        values["schedule"] = req.schedule
        values["next_run_at"] = refresh.next_run(req.schedule)
    if req.secrets is not None or req.options is not None:
        stored = crypto.decrypt(row["config"])
        merged = {**stored, **{k: v for k, v in (req.secrets or {}).items() if str(v or "").strip()}}
        secrets, options = connectors.validate(row["kind"], merged, {**(row["options"] or {}), **(req.options or {})})
        await run_in_threadpool(connectors.fetch, row["kind"], secrets, options)
        values.update(config=crypto.encrypt(secrets), options=options)
    if values:
        with db.engine.begin() as c:
            c.execute(update(DS).where(DS.c.id == source_id).values(**values))
            audit.record("source.update", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="data_source",
                         target_id=source_id, detail={"fields": sorted(k for k in values if k != "config")},
                         request=ctx.request, conn=c)
    with db.engine.connect() as c:
        return _out(_get(c, source_id, ctx.workspace_id))


@router.delete("/data-sources/{source_id}")
def delete_source(source_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        _get(c, source_id, ctx.workspace_id)
        c.execute(update(db.projects).where(db.projects.c.data_source_id == source_id).values(data_source_id=None))
        c.execute(delete(DS).where(DS.c.id == source_id))
        audit.record("source.delete", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="data_source",
                     target_id=source_id, request=ctx.request, conn=c)
    return {"deleted": True}


@router.post("/data-sources/{source_id}/load")
async def load_source(source_id: str, ctx: Ctx = Depends(editor_ctx)):
    """Import the source's current data into a new analysis session (like an upload)."""
    with db.engine.connect() as c:
        row = _get(c, source_id, ctx.workspace_id)
    df = await run_in_threadpool(refresh.fetch_source, dict(row))
    s = storage.sessions.create(ctx.principal.owner, {storage.MAIN_TABLE: df}, multi=False)
    return {"session_id": s.id, "data_source_id": source_id, "summary": DataProcessor.get_data_summary(df),
            "sample_data": records(df, 5), "columns": [str(c) for c in df.columns], "shape": [int(x) for x in df.shape]}


@router.post("/data-sources/{source_id}/refresh")
async def refresh_now(source_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        _get(c, source_id, ctx.workspace_id)
    result = await run_in_threadpool(refresh.refresh_source, source_id, ctx.user_id)
    if result.get("status") == "error":
        raise HTTPException(status_code=400, detail=result["error"])
    return result


@router.post("/projects/{project_id}/refresh")
async def refresh_project(project_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        row = c.execute(select(db.projects.c.data_source_id).where(
            db.projects.c.id == project_id, db.projects.c.workspace_id == ctx.workspace_id)).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if not row[0]:
        raise HTTPException(status_code=400, detail="This project is not connected to a live data source.")
    result = await run_in_threadpool(refresh.refresh_source, row[0], ctx.user_id)
    if result.get("status") == "error":
        raise HTTPException(status_code=400, detail=result["error"])
    with db.engine.connect() as c:
        state = c.execute(select(db.projects.c.state).where(db.projects.c.id == project_id)).scalar()
    return {**result, "state": state}
