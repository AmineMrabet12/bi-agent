"""Refreshing saved projects from their live data source.

refresh_source(source_id) pulls fresh data once, then for every project linked to
the source: re-applies the saved cleaning steps, recomputes every dashboard chart
from its stored spec (no AI involved, so refreshes cost nothing), replaces the
project's data snapshot, updates published embeds and evaluates alerts.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import pandas as pd
from sqlalchemy import select, update

import audit
import crypto
import db
import storage
from services import chart_engine, connectors
from services.data_processor import DataProcessor, convert_numpy_types

log = logging.getLogger("agent_bi.refresh")
DS, P = db.data_sources, db.projects

INTERVALS = {"hourly": timedelta(hours=1), "daily": timedelta(days=1), "weekly": timedelta(weeks=1)}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def next_run(schedule: str, after: Optional[datetime] = None) -> Optional[datetime]:
    step = INTERVALS.get(schedule)
    return (after or _now()) + step if step else None


def fetch_source(row: Dict[str, Any]) -> pd.DataFrame:
    return connectors.fetch(row["kind"], crypto.decrypt(row["config"]), row["options"] or {})


def table_frames(session: storage.Session, key: str) -> pd.DataFrame:
    """Dashboard keys come from the frontend: 'default' (single table) or a table name."""
    name = None if key in ("default", storage.MAIN_TABLE) or not session.is_multi_table else key
    return session.frame(name)


def recompute_dashboards(state: Dict[str, Any], session: storage.Session,
                         scenario: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    dashboards = dict(state.get("dashboards") or {})
    for key, dash in dashboards.items():
        if not isinstance(dash, dict) or not dash.get("charts"):
            continue
        try:
            df = table_frames(session, key)
        except Exception:  # noqa: BLE001 - table no longer exists
            continue
        new_charts = []
        for old in dash["charts"]:
            charts, errors = chart_engine.compute_charts(df, [old])
            new_charts.append(convert_numpy_types(charts[0]) if charts else old)
        dashboards[key] = {**dash, "charts": new_charts, "refreshed_at": _now().isoformat()}
    return dashboards


def refresh_project(project_id: str, df: pd.DataFrame, user_id: Optional[str] = None) -> Dict[str, Any]:
    with db.engine.connect() as c:
        row = c.execute(select(P).where(P.c.id == project_id)).mappings().first()
    if row is None:
        return {"project_id": project_id, "status": "missing"}
    state = dict(row["state"] or {})
    ops = (state.get("appliedCleaningOperations") or {}).get("default") or []
    session = storage.Session(id=project_id, owner=f"project:{project_id}", is_multi_table=False,
                              table_order=[storage.MAIN_TABLE], tables={storage.MAIN_TABLE: df})
    if ops:
        try:
            session.cleaned[storage.MAIN_TABLE] = DataProcessor.apply_cleaning_operations(df, ops)
        except Exception as e:  # noqa: BLE001 - keep raw data if a step no longer applies
            log.warning("Cleaning steps failed on refresh of %s: %s", project_id, e)
    state["dashboards"] = recompute_dashboards(state, session)
    state["lastRefreshedAt"] = _now().isoformat()
    state["dataSummary"] = DataProcessor.get_data_summary(session.frame(None))
    storage.save_project_snapshot(project_id, session)
    with db.engine.begin() as c:
        c.execute(update(P).where(P.c.id == project_id).values(state=convert_numpy_types(state), has_snapshot=True,
                                                              updated_at=_now()))
    refresh_embeds(project_id, session)
    try:
        from services import alerts

        alerts.evaluate_project(project_id, state)
    except ImportError:
        pass
    except Exception:  # noqa: BLE001
        log.exception("Alert evaluation failed for %s", project_id)
    audit.record("project.refresh", user_id=user_id, workspace_id=row["workspace_id"], target_type="project",
                 target_id=project_id, detail={"rows": int(len(df))})
    return {"project_id": project_id, "status": "ok", "rows": int(len(df))}


def refresh_embeds(project_id: str, session: storage.Session) -> int:
    E = db.embeds
    with db.engine.connect() as c:
        rows = c.execute(select(E.c.id, E.c.payload, E.c.table_key)
                         .where(E.c.project_id == project_id, E.c.revoked.is_(False))).mappings().all()
    for r in rows:
        payload = dict(r["payload"] or {})
        try:
            df = table_frames(session, r["table_key"] or "default")
            charts, _ = chart_engine.compute_charts(df, payload.get("charts") or [])
        except Exception:  # noqa: BLE001
            continue
        if charts:
            payload["charts"] = charts
            payload["refreshed_at"] = _now().isoformat()
            with db.engine.begin() as c:
                c.execute(update(E).where(E.c.id == r["id"]).values(payload=convert_numpy_types(payload),
                                                                    updated_at=_now()))
    return len(rows)


def refresh_source(source_id: str, user_id: Optional[str] = None) -> Dict[str, Any]:
    with db.engine.connect() as c:
        src = c.execute(select(DS).where(DS.c.id == source_id)).mappings().first()
        project_ids = c.execute(select(P.c.id).where(P.c.data_source_id == source_id)).scalars().all()
    if src is None:
        return {"status": "missing"}
    started = _now()
    try:
        df = fetch_source(dict(src))
    except Exception as e:  # noqa: BLE001
        msg = getattr(e, "detail", None) or str(e) or type(e).__name__
        with db.engine.begin() as c:
            c.execute(update(DS).where(DS.c.id == source_id).values(
                last_run_at=started, last_status="error", last_error=str(msg)[:1000],
                next_run_at=next_run(src["schedule"], started)))
        audit.record("source.refresh_failed", user_id=user_id, workspace_id=src["workspace_id"],
                     target_type="data_source", target_id=source_id, detail={"error": str(msg)[:300]})
        return {"status": "error", "error": str(msg)}
    results = []
    for pid in project_ids:
        try:
            results.append(refresh_project(pid, df, user_id))
        except Exception as e:  # noqa: BLE001
            log.exception("Refresh failed for project %s", pid)
            results.append({"project_id": pid, "status": "error", "error": str(e)[:200]})
    with db.engine.begin() as c:
        c.execute(update(DS).where(DS.c.id == source_id).values(
            last_run_at=started, last_status="ok", last_error=None, last_rows=int(len(df)),
            next_run_at=next_run(src["schedule"], started)))
    return {"status": "ok", "rows": int(len(df)), "projects": results}


def due_sources(limit: int = 20) -> List[str]:
    with db.engine.connect() as c:
        return c.execute(select(DS.c.id).where(DS.c.schedule != "manual", DS.c.next_run_at.is_not(None),
                                               DS.c.next_run_at <= _now())
                         .order_by(DS.c.next_run_at).limit(limit)).scalars().all()
