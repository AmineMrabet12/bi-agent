"""Background jobs: live-data refreshes, scheduled report e-mails, alerts, outbox.

One thread per server process wakes every SCHEDULER_INTERVAL_SECONDS. On Postgres a
transaction-level advisory lock makes sure only one process runs a tick when several
workers or servers share the database. Set SCHEDULER_ENABLED=false to turn it off
(tests call run_once() directly instead).
"""
from __future__ import annotations

import logging
import threading
from typing import Dict

from sqlalchemy import text

import db
from config import settings

log = logging.getLogger("agent_bi.scheduler")
_LOCK_KEY = 7_302_119  # arbitrary, constant
_stop = threading.Event()
_thread: threading.Thread | None = None


def run_once() -> Dict[str, int]:
    """Run every due job once. Safe to call concurrently: other callers skip."""
    from services import mailer, refresh

    counts = {"sources": 0, "reports": 0, "emails": 0}
    with db.engine.connect() as lock_conn:
        if db.is_postgres():
            got = lock_conn.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": _LOCK_KEY}).scalar()
            if not got:
                return counts
        try:
            for sid in refresh.due_sources():
                refresh.refresh_source(sid)
                counts["sources"] += 1
            try:
                from services import reports

                counts["reports"] = reports.send_due()
            except ImportError:
                pass
            counts["emails"] = mailer.process_outbox()
        finally:
            if db.is_postgres():
                lock_conn.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": _LOCK_KEY})
                lock_conn.commit()
    return counts


def _loop() -> None:
    while not _stop.wait(settings.scheduler_interval_seconds):
        try:
            done = run_once()
            if any(done.values()):
                log.info("Scheduler tick: %s", done)
        except Exception:  # noqa: BLE001 - never let the thread die
            log.exception("Scheduler tick failed")


def start() -> None:
    global _thread
    if not settings.scheduler_enabled or (_thread and _thread.is_alive()):
        return
    _stop.clear()
    _thread = threading.Thread(target=_loop, name="agent-bi-scheduler", daemon=True)
    _thread.start()
    log.info("Scheduler started (every %ss)", settings.scheduler_interval_seconds)


def stop() -> None:
    _stop.set()
