"""Persistence: analysis sessions (disk-backed), published embeds and AI usage (database).

Sessions used to live in module-level dicts, which meant data vanished on every
restart and was invisible to the second gunicorn worker. They are now written to
DATA_DIR, cached in memory, bound to their owner and expired after a TTL.
"""
from __future__ import annotations

import hashlib
import json
import secrets
import shutil
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import HTTPException
from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError

import db
from config import settings

MAIN_TABLE = "__main__"
JOINED_TABLE = "joined_table"

_SESSIONS_DIR = settings.data_dir / "sessions"
_SESSIONS_DIR.mkdir(parents=True, exist_ok=True)


def _file_key(name: str) -> str:
    return hashlib.sha256(name.encode("utf-8")).hexdigest()[:24]


@dataclass
class Session:
    id: str
    owner: str
    is_multi_table: bool = False
    table_order: List[str] = field(default_factory=list)
    tables: Dict[str, pd.DataFrame] = field(default_factory=dict)
    cleaned: Dict[str, pd.DataFrame] = field(default_factory=dict)
    model_schema: Optional[Dict[str, Any]] = None
    dashboards: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    # ------------------------------------------------------------------
    def key(self, table_name: Optional[str]) -> str:
        """Map the API's optional table_name onto an internal table key."""
        if not self.is_multi_table:
            return MAIN_TABLE
        if not table_name:
            raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")
        return table_name

    def frame(self, table_name: Optional[str], prefer_cleaned: bool = True) -> pd.DataFrame:
        key = self.key(table_name)
        if prefer_cleaned and key in self.cleaned:
            return self.cleaned[key]
        if key not in self.tables:
            if key == JOINED_TABLE:
                raise HTTPException(status_code=404, detail="Joined table not found. Create a join first.")
            raise HTTPException(status_code=404, detail=f"Table '{table_name}' not found in this session")
        return self.tables[key]

    def original(self, table_name: Optional[str]) -> pd.DataFrame:
        return self.frame(table_name, prefer_cleaned=False)

    def has_cleaned(self, table_name: Optional[str]) -> bool:
        return self.key(table_name) in self.cleaned


def _write_dir(session: Session, d: Path) -> None:
    """Write a session's frames (pickles) and metadata into directory d."""
    d.mkdir(parents=True, exist_ok=True)
    names: Dict[str, Dict[str, str]] = {"tables": {}, "cleaned": {}}
    for bucket in ("tables", "cleaned"):
        for name, df in getattr(session, bucket).items():
            fk = _file_key(f"{bucket}:{name}")
            df.to_pickle(d / f"{fk}.pkl")
            names[bucket][name] = fk
    keep = {f"{fk}.pkl" for b in names.values() for fk in b.values()}
    for p in d.glob("*.pkl"):
        if p.name not in keep:
            p.unlink(missing_ok=True)
    meta = {
        "id": session.id,
        "owner": session.owner,
        "is_multi_table": session.is_multi_table,
        "table_order": session.table_order,
        "files": names,
        "model_schema": session.model_schema,
        "dashboards": session.dashboards,
        "created_at": session.created_at,
        "updated_at": session.updated_at,
    }
    tmp = d / "meta.json.tmp"
    tmp.write_text(json.dumps(meta, default=str))
    tmp.replace(d / "meta.json")


def _read_dir(d: Path) -> Session:
    meta = json.loads((d / "meta.json").read_text())
    s = Session(
        id=meta["id"],
        owner=meta["owner"],
        is_multi_table=meta.get("is_multi_table", False),
        table_order=meta.get("table_order", []),
        model_schema=meta.get("model_schema"),
        dashboards=meta.get("dashboards", {}),
        created_at=meta.get("created_at", time.time()),
        updated_at=meta.get("updated_at", time.time()),
    )
    for bucket in ("tables", "cleaned"):
        for name, fk in meta.get("files", {}).get(bucket, {}).items():
            p = d / f"{fk}.pkl"
            if p.exists():
                # Files are written only by this server (never user supplied).
                getattr(s, bucket)[name] = pd.read_pickle(p)
    return s


class SessionStore:
    def __init__(self) -> None:
        self._cache: Dict[str, Session] = {}
        self._mtimes: Dict[str, float] = {}
        self._lock = threading.RLock()

    # -- paths ---------------------------------------------------------
    @staticmethod
    def _dir(session_id: str) -> Path:
        # session ids are uuid4 strings; validate to rule out path traversal
        try:
            uuid.UUID(session_id)
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(status_code=404, detail="Session not found")
        return _SESSIONS_DIR / session_id

    # -- create / save / load -----------------------------------------
    def create(self, owner: str, tables: Dict[str, pd.DataFrame], multi: bool) -> Session:
        session = Session(id=str(uuid.uuid4()), owner=owner, is_multi_table=multi)
        for name, df in tables.items():
            key = name if multi else MAIN_TABLE
            session.tables[key] = df
            session.table_order.append(key)
        self.save(session)
        return session

    def save(self, session: Session) -> None:
        with self._lock:
            session.updated_at = time.time()
            d = self._dir(session.id)
            _write_dir(session, d)
            self._cache[session.id] = session
            self._mtimes[session.id] = (d / "meta.json").stat().st_mtime

    def _load(self, session_id: str) -> Optional[Session]:
        d = self._dir(session_id)
        meta_path = d / "meta.json"
        if not meta_path.exists():
            return None
        mtime = meta_path.stat().st_mtime
        cached = self._cache.get(session_id)
        if cached and self._mtimes.get(session_id) == mtime:
            return cached
        s = _read_dir(d)
        self._cache[session_id] = s
        self._mtimes[session_id] = mtime
        return s

    def get(self, session_id: Optional[str], owner: str) -> Session:
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
        with self._lock:
            s = self._load(session_id)
        if s is None or s.updated_at < time.time() - settings.session_ttl_hours * 3600:
            raise HTTPException(
                status_code=404,
                detail="Session not found or expired. Please load your data again.",
            )
        # Same 404 as "missing" so ids of other tenants cannot be probed.
        if not secrets.compare_digest(s.owner, owner):
            raise HTTPException(status_code=404, detail="Session not found or expired. Please load your data again.")
        return s

    def purge_expired(self) -> int:
        cutoff = time.time() - settings.session_ttl_hours * 3600
        removed = 0
        for d in _SESSIONS_DIR.iterdir():
            meta = d / "meta.json"
            try:
                if meta.exists() and meta.stat().st_mtime < cutoff:
                    shutil.rmtree(d, ignore_errors=True)
                    self._cache.pop(d.name, None)
                    removed += 1
            except OSError:
                continue
        return removed


sessions = SessionStore()


# ---------------------------------------------------------------------------
# Project snapshots: the data behind a saved project, kept so it can be reopened,
# refreshed, shared, e-mailed and alerted on without re-importing the file.
# ---------------------------------------------------------------------------
_PROJECTS_DIR = settings.data_dir / "projects"
_PROJECTS_DIR.mkdir(parents=True, exist_ok=True)


def _project_dir(project_id: str) -> Path:
    try:
        uuid.UUID(project_id)
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(status_code=404, detail="Project not found")
    return _PROJECTS_DIR / project_id


def save_project_snapshot(project_id: str, session: Session) -> None:
    """Store `session`'s data as the project's snapshot (atomic directory swap)."""
    final = _project_dir(project_id)
    tmp = _PROJECTS_DIR / f".{project_id}.{uuid.uuid4().hex[:8]}"
    snap = Session(id=session.id, owner=f"project:{project_id}", is_multi_table=session.is_multi_table,
                   table_order=list(session.table_order), tables=dict(session.tables), cleaned=dict(session.cleaned),
                   model_schema=session.model_schema, dashboards=dict(session.dashboards))
    _write_dir(snap, tmp)
    old = None
    if final.exists():
        old = _PROJECTS_DIR / f".old.{project_id}.{uuid.uuid4().hex[:8]}"
        final.rename(old)
    tmp.rename(final)
    if old:
        shutil.rmtree(old, ignore_errors=True)


def load_project_snapshot(project_id: str) -> Optional[Session]:
    d = _project_dir(project_id)
    if not (d / "meta.json").exists():
        return None
    return _read_dir(d)


def session_from_snapshot(project_id: str, owner: str) -> Optional[Session]:
    """A fresh analysis session (new id, owned by the caller) loaded from the snapshot."""
    snap = load_project_snapshot(project_id)
    if snap is None:
        return None
    s = Session(id=str(uuid.uuid4()), owner=owner, is_multi_table=snap.is_multi_table,
                table_order=snap.table_order, tables=snap.tables, cleaned=snap.cleaned,
                model_schema=snap.model_schema, dashboards=snap.dashboards)
    sessions.save(s)
    return s


def delete_project_snapshot(project_id: str) -> None:
    try:
        shutil.rmtree(_project_dir(project_id), ignore_errors=True)
    except HTTPException:
        pass


# ---------------------------------------------------------------------------
# Embeds + usage metering (PostgreSQL via db.py)
# ---------------------------------------------------------------------------
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _today() -> str:
    return _now().strftime("%Y-%m-%d")


def _iso(v: Any) -> str:
    return db.iso(v) if isinstance(v, datetime) else str(v)


def new_embed_id() -> str:
    return "emb_" + secrets.token_urlsafe(18)


def upsert_embed(embed_id: str, owner: str, title: str, payload: Dict[str, Any],
                 allowed_origins: List[str], theme: str) -> None:
    E = db.embeds
    with db.engine.begin() as c:
        row = c.execute(select(E.c.owner).where(E.c.id == embed_id).with_for_update()).first()
        if row and row.owner != owner:
            raise HTTPException(status_code=404, detail="Embed not found")
        values = dict(title=title, payload=payload, allowed_origins=allowed_origins, theme=theme,
                      updated_at=_now(), revoked=False)
        if row:
            c.execute(update(E).where(E.c.id == embed_id).values(**values))
        else:
            c.execute(insert(E).values(id=embed_id, owner=owner, created_at=_now(), views=0, **values))


def get_embed(embed_id: str, count_view: bool = False) -> Optional[Dict[str, Any]]:
    E = db.embeds
    with db.engine.begin() as c:
        row = c.execute(select(E).where(E.c.id == embed_id, E.c.revoked.is_(False))).mappings().first()
        if not row:
            return None
        if count_view:
            c.execute(update(E).where(E.c.id == embed_id).values(views=E.c.views + 1))
    return {
        "id": row["id"],
        "owner": row["owner"],
        "title": row["title"],
        "payload": row["payload"],
        "allowed_origins": row["allowed_origins"],
        "theme": row["theme"],
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
        "views": row["views"],
        "project_id": row["project_id"],
        "filter_columns": row["filter_columns"] or [],
    }


def list_embeds(owner: str) -> List[Dict[str, Any]]:
    E = db.embeds
    with db.engine.connect() as c:
        rows = c.execute(
            select(E.c.id, E.c.title, E.c.allowed_origins, E.c.theme, E.c.created_at, E.c.updated_at, E.c.views)
            .where(E.c.owner == owner, E.c.revoked.is_(False))
            .order_by(E.c.updated_at.desc())
        ).mappings().all()
    return [{**r, "created_at": _iso(r["created_at"]), "updated_at": _iso(r["updated_at"])} for r in rows]


def revoke_embed(embed_id: str, owner: str) -> bool:
    E = db.embeds
    with db.engine.begin() as c:
        res = c.execute(update(E).where(E.c.id == embed_id, E.c.owner == owner).values(revoked=True))
        return res.rowcount > 0


def ai_calls_today(owner: str) -> int:
    U = db.ai_usage
    with db.engine.connect() as c:
        v = c.execute(select(U.c.calls).where(U.c.owner == owner, U.c.day == _today())).scalar()
    return int(v or 0)


def record_ai_usage(owner: str, input_tokens: int, output_tokens: int) -> None:
    U = db.ai_usage
    day, i, o = _today(), int(input_tokens or 0), int(output_tokens or 0)
    bump = dict(calls=U.c.calls + 1, input_tokens=U.c.input_tokens + i, output_tokens=U.c.output_tokens + o)
    where = (U.c.owner == owner) & (U.c.day == day)
    with db.engine.begin() as c:
        if c.execute(update(U).where(where).values(**bump)).rowcount:
            return
    try:
        with db.engine.begin() as c:
            c.execute(insert(U).values(owner=owner, day=day, calls=1, input_tokens=i, output_tokens=o))
    except IntegrityError:  # another request created today's row first
        with db.engine.begin() as c:
            c.execute(update(U).where(where).values(**bump))


def usage_summary(owner: str, days: int = 30) -> List[Dict[str, Any]]:
    U = db.ai_usage
    with db.engine.connect() as c:
        rows = c.execute(
            select(U.c.day, U.c.calls, U.c.input_tokens, U.c.output_tokens)
            .where(U.c.owner == owner).order_by(U.c.day.desc()).limit(days)
        ).mappings().all()
    return [dict(r) for r in rows]


db.init_db()
