"""Audit trail: who did what, when, from where."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import Request

import db

log = logging.getLogger("agent_bi.audit")


def client_ip(request: Optional[Request]) -> Optional[str]:
    if request is None or request.client is None:
        return None
    return request.client.host


def record(action: str, *, user_id: Optional[str] = None, workspace_id: Optional[str] = None,
           target_type: Optional[str] = None, target_id: Optional[str] = None,
           detail: Optional[Dict[str, Any]] = None, request: Optional[Request] = None, conn=None) -> None:
    """Append one entry. Never raises: auditing must not break the action itself."""
    row = dict(action=action, user_id=user_id, workspace_id=workspace_id, target_type=target_type,
               target_id=target_id, detail=detail or {}, ip=client_ip(request),
               created_at=datetime.now(timezone.utc))
    try:
        if conn is not None:
            conn.execute(db.audit_log.insert().values(**row))
        else:
            with db.engine.begin() as c:
                c.execute(db.audit_log.insert().values(**row))
    except Exception:  # noqa: BLE001
        log.exception("Could not write audit entry %s", action)
