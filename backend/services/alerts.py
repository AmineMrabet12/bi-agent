"""KPI alerts and anomaly detection, evaluated after each data refresh."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from sqlalchemy import select, update

import db
from config import settings
from services import mailer

log = logging.getLogger("agent_bi.alerts")
AL, P, W = db.alerts, db.projects, db.workspaces
COOLDOWN = timedelta(hours=20)  # at most one e-mail a day per alert


def _now() -> datetime:
    return datetime.now(timezone.utc)


def find_chart(state: Dict[str, Any], chart_id: str) -> Optional[Dict[str, Any]]:
    for dash in (state.get("dashboards") or {}).values():
        for ch in (dash or {}).get("charts") or []:
            if ch.get("id") == chart_id:
                return ch
    return None


def series_points(chart: Dict[str, Any]) -> List[float]:
    """The chart's main series, without an incomplete last period."""
    d = chart.get("data") or {}
    if "spark" in d and d.get("spark"):
        pts = d["spark"]
    elif d.get("series"):
        pts = d["series"][0]["values"]
        if d.get("partial_last"):
            pts = pts[:-1]
    else:
        return []
    return [float(v) for v in pts if v is not None]


def current_value(chart: Dict[str, Any]) -> Optional[float]:
    d = chart.get("data") or {}
    if d.get("value") is not None:
        return float(d["value"])
    pts = series_points(chart)
    return pts[-1] if pts else None


def check(alert: Dict[str, Any], chart: Dict[str, Any]) -> Tuple[bool, Optional[float], str]:
    """Return (triggered, value, explanation)."""
    value = current_value(chart)
    if value is None:
        return False, None, "no value"
    cond, thr = alert["condition"], alert.get("threshold")
    if cond == "above":
        return value > float(thr), value, f"{value:,.2f} is above {float(thr):,.2f}"
    if cond == "below":
        return value < float(thr), value, f"{value:,.2f} is below {float(thr):,.2f}"
    if cond == "change_pct":
        d = chart.get("data") or {}
        delta = d.get("delta_pct")
        if delta is None:
            pts = series_points(chart)
            if len(pts) < 2 or pts[-2] == 0:
                return False, value, "not enough history"
            delta = (pts[-1] - pts[-2]) / abs(pts[-2]) * 100
        return abs(delta) >= float(thr), value, f"changed by {delta:+.1f}% (limit ±{float(thr):.0f}%)"
    if cond == "anomaly":
        pts = series_points(chart)
        if len(pts) < 8:
            return False, value, "not enough history"
        hist, last = np.array(pts[:-1]), pts[-1]
        med = float(np.median(hist))
        mad = float(np.median(np.abs(hist - med))) * 1.4826 or float(np.std(hist)) or 1.0
        z = (last - med) / mad
        return abs(z) >= 3.5, last, f"latest value {last:,.2f} is unusual (typical {med:,.2f}, score {z:+.1f})"
    return False, value, "unknown condition"


def _email(alert, project, ws, chart, explanation) -> None:
    from sharing import brand_of

    brand = brand_of(ws)
    link = f"{settings.public_base_url}/?project={project['id']}"
    html = mailer.wrap(
        f'<h1 style="font-size:18px;margin:0 0 8px">{mailer.esc(alert["name"])}</h1>'
        f'<p style="margin:0 0 6px;color:#3f3f46">{mailer.esc(chart.get("title", ""))} in '
        f'<b>{mailer.esc(project["name"])}</b>: {mailer.esc(explanation)}.</p>'
        f'<p style="margin:22px 0 0"><a href="{mailer.esc(link)}" style="background:{mailer.esc(brand["accent"])};'
        f'color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none;font-weight:600">Open dashboard</a></p>',
        brand=brand["name"])
    mailer.queue(alert["recipients"], f"Alert: {alert['name']}", html, workspace_id=ws.get("id"))


def evaluate_project(project_id: str, state: Optional[Dict[str, Any]] = None, force: bool = False) -> List[Dict[str, Any]]:
    with db.engine.connect() as c:
        project = c.execute(select(P).where(P.c.id == project_id)).mappings().first()
        if project is None:
            return []
        ws = dict(c.execute(select(W).where(W.c.id == project["workspace_id"])).mappings().first() or {})
        rows = c.execute(select(AL).where(AL.c.project_id == project_id, AL.c.enabled.is_(True))).mappings().all()
    state = state or project["state"] or {}
    results = []
    for a in rows:
        chart = find_chart(state, a["chart_id"])
        if chart is None:
            results.append({"id": a["id"], "triggered": False, "detail": "chart not found"})
            continue
        triggered, value, explanation = check(dict(a), chart)
        last = a["last_triggered_at"]
        if last is not None and last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        send = triggered and (force or last is None or _now() - last > COOLDOWN)
        if send:
            _email(dict(a), project, ws, chart, explanation)
        with db.engine.begin() as c:
            c.execute(update(AL).where(AL.c.id == a["id"]).values(
                last_value=value, last_checked_at=_now(), **({"last_triggered_at": _now()} if send else {})))
        results.append({"id": a["id"], "triggered": triggered, "sent": send, "value": value, "detail": explanation})
    return results
