"""Relational storage: users, projects, saved cleaning rules, embeds and AI usage.

Runs on PostgreSQL (docker compose up -d db). When DATABASE_URL is not set it falls
back to a local SQLite file, which keeps the smoke test and quick experiments
dependency-free. Only portable SQLAlchemy Core is used, so both behave the same.

Uploaded datasets are not stored here: they stay in DATA_DIR/sessions and expire
after SESSION_TTL_HOURS (see storage.py).
"""
from __future__ import annotations

import logging
import time
from sqlalchemy import (
    JSON, BigInteger, Boolean, Column, DateTime, ForeignKey, Index, Integer, MetaData, PrimaryKeyConstraint,
    String, Table, create_engine, select, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError

from config import settings

log = logging.getLogger("agent_bi.db")

# JSONB on Postgres (indexable, compact), plain JSON text elsewhere.
JSONType = JSON().with_variant(JSONB(), "postgresql")

metadata = MetaData()

users = Table(
    "users", metadata,
    Column("id", String(36), primary_key=True),
    Column("email", String(320), nullable=False, unique=True),  # stored lower-case
    Column("password_hash", String(255), nullable=False),
    Column("phone", String(32)),
    Column("language", String(8), nullable=False, server_default="en"),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("last_login_at", DateTime(timezone=True)),
)

projects = Table(
    "projects", metadata,
    Column("id", String(36), primary_key=True),
    Column("user_id", String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("name", String(200), nullable=False),
    # Full workspace snapshot: pipeline steps, dashboards, report, pivots, quality results…
    Column("state", JSONType, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
)
Index("ix_projects_user_updated", projects.c.user_id, projects.c.updated_at)

cleaning_configs = Table(
    "cleaning_configs", metadata,
    Column("user_id", String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("file_name", String(255), nullable=False),
    Column("cleaning_steps", JSONType, nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
    PrimaryKeyConstraint("user_id", "file_name"),
)

embeds = Table(
    "embeds", metadata,
    Column("id", String(80), primary_key=True),
    Column("owner", String(200), nullable=False, index=True),  # "user:<id>" or "anon:<client id>"
    Column("title", String(200), nullable=False),
    Column("payload", JSONType, nullable=False),
    Column("allowed_origins", JSONType, nullable=False),
    Column("theme", String(16), nullable=False, server_default="light"),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
    Column("revoked", Boolean, nullable=False, server_default="false"),
    Column("views", Integer, nullable=False, server_default="0"),
)

ai_usage = Table(
    "ai_usage", metadata,
    Column("owner", String(200), nullable=False),
    Column("day", String(10), nullable=False),  # YYYY-MM-DD (UTC)
    Column("calls", Integer, nullable=False, server_default="0"),
    Column("input_tokens", BigInteger, nullable=False, server_default="0"),
    Column("output_tokens", BigInteger, nullable=False, server_default="0"),
    PrimaryKeyConstraint("owner", "day"),
)


def _make_engine() -> Engine:
    url = settings.database_url or f"sqlite:///{settings.data_dir / 'agentbi.sqlite3'}"
    if url.startswith("postgres://"):  # common shorthand; SQLAlchemy wants the dialect name
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("sqlite"):
        return create_engine(url, connect_args={"check_same_thread": False, "timeout": 10}, future=True)
    return create_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=10, future=True)


engine: Engine = _make_engine()


def is_postgres() -> bool:
    return engine.dialect.name == "postgresql"


def init_db(wait_seconds: int = 30) -> None:
    """Create missing tables; waits for the database to accept connections first."""
    deadline = time.monotonic() + wait_seconds
    while True:
        try:
            with engine.connect() as c:
                c.execute(text("SELECT 1"))
            break
        except OperationalError as e:
            if time.monotonic() > deadline:
                raise RuntimeError(
                    "Cannot reach the database at DATABASE_URL. Start it with `docker compose up -d db` "
                    "(or ./run.sh), then try again."
                ) from e
            time.sleep(1)
    metadata.create_all(engine)
    _import_legacy_sqlite()
    log.info("Database ready (%s)", engine.dialect.name)


def _import_legacy_sqlite() -> None:
    """One-time copy of embeds and usage from the old DATA_DIR/app.sqlite3 into Postgres."""
    legacy = settings.data_dir / "app.sqlite3"
    if not is_postgres() or not legacy.exists():
        return
    import json
    import sqlite3
    from datetime import datetime

    with engine.begin() as c:
        if c.execute(select(embeds.c.id).limit(1)).first() or c.execute(select(ai_usage.c.owner).limit(1)).first():
            return
        src = sqlite3.connect(legacy)
        src.row_factory = sqlite3.Row
        try:
            names = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            n_emb = n_use = 0
            if "embeds" in names:
                for r in src.execute("SELECT * FROM embeds"):
                    c.execute(embeds.insert().values(
                        id=r["id"], owner=r["owner"], title=r["title"], payload=json.loads(r["payload"]),
                        allowed_origins=json.loads(r["allowed_origins"]), theme=r["theme"],
                        created_at=datetime.fromisoformat(r["created_at"]),
                        updated_at=datetime.fromisoformat(r["updated_at"]),
                        revoked=bool(r["revoked"]), views=r["views"],
                    ))
                    n_emb += 1
            if "ai_usage" in names:
                for r in src.execute("SELECT * FROM ai_usage"):
                    c.execute(ai_usage.insert().values(**dict(r)))
                    n_use += 1
        finally:
            src.close()
    if n_emb or n_use:
        log.info("Imported %d embeds and %d usage rows from %s", n_emb, n_use, legacy)
    legacy.rename(legacy.with_suffix(".sqlite3.imported"))

