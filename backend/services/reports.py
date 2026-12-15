"""Scheduled report e-mails: the dashboard's headline numbers, chart takeaways and insights.

Built from the project's saved (and refreshed) dashboard, so sending costs no AI
calls. The PowerPoint version is one click away in the app.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import select, update

import db
from config import settings
from services import mailer

log = logging.getLogger("agent_bi.reports")
RS, P, W = db.report_schedules, db.projects, db.workspaces


def _now() -> datetime:
    return datetime.now(timezone.utc)


def next_send(frequency: str, hour: int, weekday: int = 0, after: Optional[datetime] = None) -> datetime:
    after = after or _now()
    base = after.replace(minute=0, second=0, microsecond=0, hour=hour)
    if frequency == "daily":
        return base if base > after else base + timedelta(days=1)
    if frequency == "weekly":
        days = (weekday - base.weekday()) % 7
        cand = base + timedelta(days=days)
        return cand if cand > after else cand + timedelta(days=7)
    # monthly: the 1st of the month
    cand = base.replace(day=1)
    if cand <= after:
        y, m = (cand.year + 1, 1) if cand.month == 12 else (cand.year, cand.month + 1)
        cand = cand.replace(year=y, month=m)
    return cand


def fmt(value: Any, chart: Dict[str, Any]) -> str:
    if value is None:
        return "–"
    v = float(value)
    f = chart.get("value_format")
    if f == "percent":
        return f"{v:.1f}%" if abs(v) > 1 else f"{v * 100:.1f}%"
    if f == "compact" or abs(v) >= 1_000_000:
        for div, suffix in ((1e9, "B"), (1e6, "M"), (1e3, "k")):
            if abs(v) >= div:
                return f"{v / div:.1f}{suffix}"
    text = f"{v:,.0f}" if abs(v) >= 100 or v.is_integer() else f"{v:,.2f}"
    if f == "currency":
        cur = (chart.get("currency") or "").upper()
        sym = {"EUR": "€", "USD": "$", "GBP": "£"}.get(cur, cur + " ")
        return f"{sym}{text}" if sym in ("$", "£") else f"{text} {sym.strip()}"
    return text


def _kpi_cells(charts: List[Dict[str, Any]], accent: str) -> str:
    cells = []
    for ch in [c for c in charts if c.get("type") == "kpi"][:4]:
        d = ch.get("data") or {}
        delta = d.get("delta_pct")
        delta_html = ""
        if delta is not None:
            color = "#15803d" if delta >= 0 else "#b91c1c"
            delta_html = f'<div style="font-size:12px;color:{color}">{"▲" if delta >= 0 else "▼"} {abs(delta):.1f}%</div>'
        cells.append(
            f'<td style="padding:12px;border:1px solid #e4e4e7;border-radius:10px;width:25%;vertical-align:top">'
            f'<div style="font-size:12px;color:#71717a">{mailer.esc(ch.get("title", ""))}</div>'
            f'<div style="font-size:20px;font-weight:700;color:#18181b;margin-top:4px">{mailer.esc(fmt(d.get("value"), ch))}</div>'
            f'{delta_html}</td>')
    if not cells:
        return ""
    return f'<table role="presentation" style="width:100%;border-spacing:8px;margin:0 -8px 16px">{"".join(cells)}</table>'


def _chart_lines(charts: List[Dict[str, Any]]) -> str:
    items = []
    for ch in [c for c in charts if c.get("type") != "kpi"][:8]:
        d = ch.get("data") or {}
        detail = ""
        labels, series = d.get("labels") or [], d.get("series") or []
        if labels and series and series[0].get("values"):
            vals = series[0]["values"]
            if d.get("temporal"):
                detail = f"latest {labels[-1]}: {fmt(vals[-1], ch)}"
            else:
                top = max(range(len(vals)), key=lambda i: vals[i] or 0)
                detail = f"top: {labels[top]} ({fmt(vals[top], ch)})"
        takeaway = ch.get("insight") or ""
        detail_html = " – " + mailer.esc(detail) if detail else ""
        takeaway_html = '<br><span style="color:#52525b">' + mailer.esc(takeaway) + "</span>" if takeaway else ""
        items.append(f'<li style="margin:0 0 8px"><b>{mailer.esc(ch.get("title", ""))}</b>{detail_html}{takeaway_html}</li>')
    return f'<ul style="padding-left:18px;margin:0 0 16px">{"".join(items)}</ul>' if items else ""


def build_email(project: Dict[str, Any], ws: Dict[str, Any]) -> Dict[str, str]:
    from sharing import brand_of

    brand = brand_of(ws)
    state = project["state"] or {}
    dashboards = [d for d in (state.get("dashboards") or {}).values() if isinstance(d, dict) and d.get("charts")]
    charts = dashboards[0]["charts"] if dashboards else []
    insights = (dashboards[0].get("insights") if dashboards else None) or []
    refreshed = state.get("lastRefreshedAt") or project["updated_at"]
    link = f"{settings.public_base_url}/?project={project['id']}"
    insight_html = ("<h2 style=\"font-size:15px;margin:16px 0 8px\">Key insights</h2><ul style=\"padding-left:18px;margin:0\">"
                    + "".join(f'<li style="margin:0 0 6px">{mailer.esc(i)}</li>' for i in insights[:6]) + "</ul>") if insights else ""
    inner = (
        f'<h1 style="font-size:20px;margin:0 0 4px">{mailer.esc(project["name"])}</h1>'
        f'<p style="margin:0 0 18px;color:#71717a;font-size:13px">Data as of {mailer.esc(str(refreshed)[:16].replace("T", " "))} UTC</p>'
        f'{_kpi_cells(charts, brand["accent"])}{_chart_lines(charts)}{insight_html}'
        f'<p style="margin:24px 0 0"><a href="{mailer.esc(link)}" style="background:{mailer.esc(brand["accent"])};color:#fff;'
        f'padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open the dashboard</a></p>'
    )
    return {"subject": f"{project['name']} – report", "html": mailer.wrap(inner, brand=brand["name"])}


def send_schedule(schedule: Dict[str, Any]) -> bool:
    with db.engine.connect() as c:
        project = c.execute(select(P).where(P.c.id == schedule["project_id"])).mappings().first()
        ws = dict(c.execute(select(W).where(W.c.id == project["workspace_id"])).mappings().first() or {}) if project else {}
    if project is None:
        return False
    mail = build_email(dict(project), ws)
    mailer.queue(schedule["recipients"], mail["subject"], mail["html"], workspace_id=ws.get("id"))
    return True


def send_due(limit: int = 50) -> int:
    with db.engine.connect() as c:
        rows = c.execute(select(RS).where(RS.c.enabled.is_(True), RS.c.next_run_at <= _now())
                         .order_by(RS.c.next_run_at).limit(limit)).mappings().all()
    sent = 0
    for r in rows:
        try:
            if send_schedule(dict(r)):
                sent += 1
        except Exception:  # noqa: BLE001
            log.exception("Report %s failed", r["id"])
        with db.engine.begin() as c:
            c.execute(update(RS).where(RS.c.id == r["id"]).values(
                last_sent_at=_now(), next_run_at=next_send(r["frequency"], r["hour"], r["weekday"])))
    return sent
