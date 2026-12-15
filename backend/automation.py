"""Scheduled report e-mails and KPI alerts on saved projects."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, insert, select, update

import audit
import auth
import db
import plans
from account import get_project_row
from context import Ctx, editor_ctx, get_ctx
from services import alerts as alert_engine
from services import mailer, reports

router = APIRouter(prefix="/api")
RS, AL, P = db.report_schedules, db.alerts, db.projects


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


def _iso(v: Any) -> Any:
    return db.iso(v)


def _recipients(emails: List[str]) -> List[str]:
    out = sorted({e.strip().lower() for e in emails if e.strip()})
    if not out:
        raise HTTPException(status_code=400, detail="Add at least one recipient.")
    if len(out) > 20:
        raise HTTPException(status_code=400, detail="20 recipients at most.")
    bad = [e for e in out if not auth.EMAIL_RE.match(e)]
    if bad:
        raise HTTPException(status_code=400, detail=f"Invalid e-mail address: {bad[0]}")
    return out


def _count(c, table, ws_id: str) -> int:
    return c.execute(select(func.count()).select_from(table).join(P, P.c.id == table.c.project_id)
                     .where(P.c.workspace_id == ws_id)).scalar() or 0


def _row_out(r) -> Dict[str, Any]:
    return {k: _iso(v) for k, v in dict(r).items() if k != "created_by"}


# ---------------------------------------------------------------------------
# Report schedules
# ---------------------------------------------------------------------------
class ScheduleReq(Body):
    recipients: List[str] = Field(..., max_length=20)
    frequency: Literal["daily", "weekly", "monthly"] = "weekly"
    weekday: int = Field(0, ge=0, le=6)
    hour: int = Field(8, ge=0, le=23)
    language: Literal["en", "fr"] = "en"
    enabled: bool = True


@router.get("/projects/{project_id}/schedules")
def list_schedules(project_id: str, ctx: Ctx = Depends(get_ctx)):
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        rows = c.execute(select(RS).where(RS.c.project_id == project_id).order_by(RS.c.created_at)).mappings().all()
    return {"schedules": [_row_out(r) for r in rows]}


@router.post("/projects/{project_id}/schedules")
def create_schedule(project_id: str, req: ScheduleReq, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        plans.check_count(ctx.plan, "schedules", _count(c, RS, ctx.workspace_id), "scheduled reports")
    sid = str(uuid.uuid4())
    with db.engine.begin() as c:
        c.execute(insert(RS).values(id=sid, project_id=project_id, recipients=_recipients(req.recipients),
                                    frequency=req.frequency, weekday=req.weekday, hour=req.hour, language=req.language,
                                    enabled=req.enabled, next_run_at=reports.next_send(req.frequency, req.hour, req.weekday),
                                    created_by=ctx.user_id, created_at=datetime.now(timezone.utc)))
        audit.record("report.schedule", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                     target_id=project_id, detail={"frequency": req.frequency}, request=ctx.request, conn=c)
    return {"id": sid}


def _schedule(c, schedule_id: str, ctx: Ctx):
    row = c.execute(select(RS).join(P, P.c.id == RS.c.project_id)
                    .where(RS.c.id == schedule_id, P.c.workspace_id == ctx.workspace_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Schedule not found")
    return row


@router.put("/schedules/{schedule_id}")
def update_schedule(schedule_id: str, req: ScheduleReq, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        _schedule(c, schedule_id, ctx)
        c.execute(update(RS).where(RS.c.id == schedule_id).values(
            recipients=_recipients(req.recipients), frequency=req.frequency, weekday=req.weekday, hour=req.hour,
            language=req.language, enabled=req.enabled,
            next_run_at=reports.next_send(req.frequency, req.hour, req.weekday)))
    return {"id": schedule_id}


@router.delete("/schedules/{schedule_id}")
def delete_schedule(schedule_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        _schedule(c, schedule_id, ctx)
        c.execute(delete(RS).where(RS.c.id == schedule_id))
    return {"deleted": True}


@router.post("/schedules/{schedule_id}/send")
def send_now(schedule_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        row = _schedule(c, schedule_id, ctx)
    reports.send_schedule(dict(row))
    mailer.process_outbox()
    return {"queued": len(row["recipients"])}


# ---------------------------------------------------------------------------
# Alerts
# ---------------------------------------------------------------------------
class AlertReq(Body):
    chart_id: str = Field(..., max_length=80)
    name: str = Field(..., min_length=1, max_length=200)
    condition: Literal["above", "below", "change_pct", "anomaly"]
    threshold: Optional[float] = None
    recipients: List[str] = Field(..., max_length=20)
    enabled: bool = True


def _check_alert(req: AlertReq, state: Dict[str, Any]) -> None:
    if req.condition != "anomaly" and req.threshold is None:
        raise HTTPException(status_code=400, detail="Set a threshold for this alert.")
    if alert_engine.find_chart(state, req.chart_id) is None:
        raise HTTPException(status_code=400, detail="That chart is not on this project's dashboard.")


@router.get("/projects/{project_id}/alerts")
def list_alerts(project_id: str, ctx: Ctx = Depends(get_ctx)):
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
        rows = c.execute(select(AL).where(AL.c.project_id == project_id).order_by(AL.c.created_at)).mappings().all()
    return {"alerts": [_row_out(r) for r in rows]}


@router.post("/projects/{project_id}/alerts")
def create_alert(project_id: str, req: AlertReq, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.connect() as c:
        project = get_project_row(c, project_id, ctx.workspace_id)
        plans.check_count(ctx.plan, "alerts", _count(c, AL, ctx.workspace_id), "alerts")
    _check_alert(req, project["state"] or {})
    aid = str(uuid.uuid4())
    with db.engine.begin() as c:
        c.execute(insert(AL).values(id=aid, project_id=project_id, chart_id=req.chart_id, name=req.name.strip(),
                                    condition=req.condition, threshold=req.threshold,
                                    recipients=_recipients(req.recipients), enabled=req.enabled,
                                    created_by=ctx.user_id, created_at=datetime.now(timezone.utc)))
        audit.record("alert.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id, target_type="project",
                     target_id=project_id, detail={"name": req.name, "condition": req.condition},
                     request=ctx.request, conn=c)
    return {"id": aid}


def _alert(c, alert_id: str, ctx: Ctx):
    row = c.execute(select(AL, P.c.state).join(P, P.c.id == AL.c.project_id)
                    .where(AL.c.id == alert_id, P.c.workspace_id == ctx.workspace_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    return row


@router.put("/alerts/{alert_id}")
def update_alert(alert_id: str, req: AlertReq, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        row = _alert(c, alert_id, ctx)
        _check_alert(req, row["state"] or {})
        c.execute(update(AL).where(AL.c.id == alert_id).values(
            chart_id=req.chart_id, name=req.name.strip(), condition=req.condition, threshold=req.threshold,
            recipients=_recipients(req.recipients), enabled=req.enabled))
    return {"id": alert_id}


@router.delete("/alerts/{alert_id}")
def delete_alert(alert_id: str, ctx: Ctx = Depends(editor_ctx)):
    with db.engine.begin() as c:
        _alert(c, alert_id, ctx)
        c.execute(delete(AL).where(AL.c.id == alert_id))
    return {"deleted": True}


@router.post("/projects/{project_id}/alerts/check")
def check_alerts(project_id: str, ctx: Ctx = Depends(editor_ctx)):
    """Evaluate this project's alerts now against the saved dashboard (sends e-mails if triggered)."""
    with db.engine.connect() as c:
        get_project_row(c, project_id, ctx.workspace_id)
    results = alert_engine.evaluate_project(project_id, force=True)
    mailer.process_outbox()
    return {"results": results}
