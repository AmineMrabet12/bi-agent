"""Persistence: analysis sessions (disk-backed), published embeds and AI usage (SQLite).

Sessions used to live in module-level dicts, which meant data vanished on every
restart and was invisible to the second gunicorn worker. They are now written to
DATA_DIR, cached in memory, bound to their owner and expired after a TTL.
"""
from __future__ import annotations

import hashlib
import json
import secrets
import shutil
import sqlite3
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import HTTPException

from config import settings

MAIN_TABLE = "__main__"
JOINED_TABLE = "joined_table"

_SESSIONS_DIR = settings.data_dir / "sessions"
_SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
_DB_PATH = settings.data_dir / "app.sqlite3"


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
            d.mkdir(parents=True, exist_ok=True)
            names: Dict[str, Dict[str, str]] = {"tables": {}, "cleaned": {}}
            for bucket in ("tables", "cleaned"):
                for name, df in getattr(session, bucket).items():
                    fk = _file_key(f"{bucket}:{name}")
                    df.to_pickle(d / f"{fk}.pkl")
                    names[bucket][name] = fk
            # remove frames that were dropped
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
        meta = json.loads(meta_path.read_text())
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
# SQLite: embeds + usage metering
# ---------------------------------------------------------------------------
_db_lock = threading.Lock()


def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(_DB_PATH, timeout=10, check_same_thread=False)
    c.row_factory = sqlite3.Row
    return c


def init_db() -> None:
    with _db_lock, _conn() as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS embeds (
                id TEXT PRIMARY KEY,
                owner TEXT NOT NULL,
                title TEXT NOT NULL,
                payload TEXT NOT NULL,
                allowed_origins TEXT NOT NULL DEFAULT '[]',
                theme TEXT NOT NULL DEFAULT 'light',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0,
                views INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_embeds_owner ON embeds(owner);
            CREATE TABLE IF NOT EXISTS ai_usage (
                owner TEXT NOT NULL,
                day TEXT NOT NULL,
                calls INTEGER NOT NULL DEFAULT 0,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (owner, day)
            );
            """
        )


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def new_embed_id() -> str:
    return "emb_" + secrets.token_urlsafe(18)


def upsert_embed(embed_id: str, owner: str, title: str, payload: Dict[str, Any],
                 allowed_origins: List[str], theme: str) -> None:
    with _db_lock, _conn() as c:
        row = c.execute("SELECT owner FROM embeds WHERE id = ?", (embed_id,)).fetchone()
        if row and row["owner"] != owner:
            raise HTTPException(status_code=404, detail="Embed not found")
        if row:
            c.execute(
                "UPDATE embeds SET title=?, payload=?, allowed_origins=?, theme=?, updated_at=?, revoked=0 WHERE id=?",
                (title, json.dumps(payload), json.dumps(allowed_origins), theme, _now(), embed_id),
            )
        else:
            c.execute(
                "INSERT INTO embeds (id, owner, title, payload, allowed_origins, theme, created_at, updated_at)"
                " VALUES (?,?,?,?,?,?,?,?)",
                (embed_id, owner, title, json.dumps(payload), json.dumps(allowed_origins), theme, _now(), _now()),
            )


def get_embed(embed_id: str, count_view: bool = False) -> Optional[Dict[str, Any]]:
    with _db_lock, _conn() as c:
        row = c.execute("SELECT * FROM embeds WHERE id = ? AND revoked = 0", (embed_id,)).fetchone()
        if not row:
            return None
        if count_view:
            c.execute("UPDATE embeds SET views = views + 1 WHERE id = ?", (embed_id,))
        return {
            "id": row["id"],
            "owner": row["owner"],
            "title": row["title"],
            "payload": json.loads(row["payload"]),
            "allowed_origins": json.loads(row["allowed_origins"]),
            "theme": row["theme"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "views": row["views"],
        }


def list_embeds(owner: str) -> List[Dict[str, Any]]:
    with _db_lock, _conn() as c:
        rows = c.execute(
            "SELECT id, title, allowed_origins, theme, created_at, updated_at, views FROM embeds"
            " WHERE owner = ? AND revoked = 0 ORDER BY updated_at DESC",
            (owner,),
        ).fetchall()
    return [
        {**dict(r), "allowed_origins": json.loads(r["allowed_origins"])} for r in rows
    ]


def revoke_embed(embed_id: str, owner: str) -> bool:
    with _db_lock, _conn() as c:
        cur = c.execute("UPDATE embeds SET revoked = 1 WHERE id = ? AND owner = ?", (embed_id, owner))
        return cur.rowcount > 0


def ai_calls_today(owner: str) -> int:
    with _db_lock, _conn() as c:
        row = c.execute("SELECT calls FROM ai_usage WHERE owner=? AND day=?", (owner, _today())).fetchone()
        return int(row["calls"]) if row else 0


def record_ai_usage(owner: str, input_tokens: int, output_tokens: int) -> None:
    with _db_lock, _conn() as c:
        c.execute(
            "INSERT INTO ai_usage (owner, day, calls, input_tokens, output_tokens) VALUES (?,?,1,?,?)"
            " ON CONFLICT(owner, day) DO UPDATE SET calls = calls + 1,"
            " input_tokens = input_tokens + excluded.input_tokens,"
            " output_tokens = output_tokens + excluded.output_tokens",
            (owner, _today(), int(input_tokens or 0), int(output_tokens or 0)),
        )


def usage_summary(owner: str, days: int = 30) -> List[Dict[str, Any]]:
    with _db_lock, _conn() as c:
        rows = c.execute(
            "SELECT day, calls, input_tokens, output_tokens FROM ai_usage WHERE owner=? ORDER BY day DESC LIMIT ?",
            (owner, days),
        ).fetchall()
    return [dict(r) for r in rows]


init_db()
