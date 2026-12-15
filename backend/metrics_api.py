"""Shared metric definitions: one agreed definition of "Revenue", "Active customers"…

The AI reuses them when it designs dashboards and answers questions, and the UI can
drop any of them on a dashboard as a KPI card.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, insert, select, update
from sqlalchemy.exc import IntegrityError

import audit
import db
from context import Ctx, editor_ctx, get_ctx, membership
from security import Principal
from services.chart_engine import AGGS, FORMATS, OPS

router = APIRouter(prefix="/api")
MT = db.metrics


class Filter(BaseModel):
    model_config = ConfigDict(extra="ignore")
    column: str = Field(..., max_length=200)
    op: str
    value: str = Field("", max_length=500)


class MetricReq(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field("", max_length=1000)
    column: str = Field("", max_length=200)
    agg: str = "sum"
    filters: List[Filter] = Field(default_factory=list, max_length=10)
    value_format: str = "number"
    currency: str = Field("", max_length=8)


def _check(req: MetricReq) -> None:
    if req.agg not in AGGS or req.agg == "none":
        raise HTTPException(status_code=400, detail="Choose an aggregation such as sum, mean or count.")
    if req.value_format not in FORMATS:
        raise HTTPException(status_code=400, detail="Unknown number format.")
    if any(f.op not in OPS for f in req.filters):
        raise HTTPException(status_code=400, detail="Unknown filter operator.")
    if not req.column and req.agg != "count":
        raise HTTPException(status_code=400, detail="Pick the column to aggregate.")


def _out(r) -> Dict[str, Any]:
    return {k: db.iso(v) for k, v in dict(r).items()
            if k not in ("workspace_id", "created_by")}


def for_workspace(workspace_id: str) -> List[Dict[str, Any]]:
    with db.engine.connect() as c:
        return [_out(r) for r in c.execute(select(MT).where(MT.c.workspace_id == workspace_id).order_by(MT.c.name)).mappings()]


def for_principal(p: Principal) -> List[Dict[str, Any]]:
    if not p.is_authenticated:
        return []
    ws = membership(p.user_id, p.workspace_hint) or membership(p.user_id, None)
    return for_workspace(ws["id"]) if ws else []


@router.get("/metrics")
def list_metrics(ctx: Ctx = Depends(get_ctx)):
    return {"metrics": for_workspace(ctx.workspace_id)}


@router.post("/metrics")
def create_metric(req: MetricReq, ctx: Ctx = Depends(editor_ctx)):
    _check(req)
    mid = str(uuid.uuid4())
    try:
        with db.engine.begin() as c:
            c.execute(insert(MT).values(id=mid, workspace_id=ctx.workspace_id, name=req.name.strip(),
                                        description=req.description, column=req.column, agg=req.agg,
                                        filters=[f.model_dump() for f in req.filters], value_format=req.value_format,
                                        currency=req.currency or None, created_by=ctx.user_id,
                                        created_at=datetime.now(timezone.utc)))
            audit.record("metric.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="metric",
                         target_id=mid, detail={"name": req.name}, request=ctx.request, conn=c)
    except IntegrityError:
        raise HTTPException(status_code=409, detail="A metric with this name already exists.")
    return {"id": mid}


@router.put("/metrics/{metric_id}")
def update_metric(metric_id: str, req: MetricReq, ctx: Ctx = Depends(editor_ctx)):
    _check(req)
    try:
        with db.engine.begin() as c:
            n = c.execute(update(MT).where(MT.c.id == metric_id, MT.c.workspace_id == ctx.workspace_id).values(
                name=req.name.strip(), description=req.description, column=req.column, agg=req.agg,
                filters=[f.model_dump() for f in req.filters], value_format=req.value_format,
                currency=req.currency or None)).rowcount
    except IntegrityError:
        raise HTTPException(status_code=409, detail="A metric with this name already exists.")
    if not n:
        raise HTTPException(status_code=404, detail="Metric not found")
    return {"id": metric_id}


@router.delete("/metrics/{metric_id}")
def delete_metric(metric_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        n = c.execute(delete(MT).where(MT.c.id == metric_id, MT.c.workspace_id == ctx.workspace_id)).rowcount
    if not n:
        raise HTTPException(status_code=404, detail="Metric not found")
    return {"deleted": True}
