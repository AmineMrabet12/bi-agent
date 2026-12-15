"""Relational storage for accounts, workspaces, projects and everything around them.

Runs on PostgreSQL (docker compose up -d db). When DATABASE_URL is not set it falls
back to a local SQLite file, which keeps the smoke test and quick experiments
dependency-free. Only portable SQLAlchemy Core is used, so both behave the same.

Datasets are not stored here: analysis sessions live in DATA_DIR/sessions (expire
after SESSION_TTL_HOURS) and saved projects keep a data snapshot in
DATA_DIR/projects (see storage.py).
"""
from __future__ import annotations

import logging
from datetime import datetime as _dt, timezone as _tz
import time
from sqlalchemy import (
    JSON, BigInteger, Boolean, Column, DateTime, ForeignKey, Index, Integer, MetaData, PrimaryKeyConstraint,
    String, Table, create_engine, inspect, select, text,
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
    # Added later (see _MIGRATIONS): owning workspace, live data source, snapshot flag.
    Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE")),
    Column("data_source_id", String(36), ForeignKey("data_sources.id", ondelete="SET NULL")),
    Column("has_snapshot", Boolean, nullable=False, server_default="false"),
)
Index("ix_projects_user_updated", projects.c.user_id, projects.c.updated_at)
Index("ix_projects_workspace_updated", projects.c.workspace_id, projects.c.updated_at)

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
    # Added later: link to a project (live refresh) and per-viewer filtering.
    Column("project_id", String(36)),
    Column("table_key", String(200)),
    Column("filter_secret", String(500)),  # encrypted; signs viewer filter tokens
    Column("filter_columns", JSONType),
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


# ---------------------------------------------------------------------------
# Workspaces, members, invitations
# ---------------------------------------------------------------------------
workspaces = Table(
    "workspaces", metadata,
    Column("id", String(36), primary_key=True),
    Column("name", String(120), nullable=False),
    Column("owner_id", String(36), ForeignKey("users.id", ondelete="SET NULL")),
    Column("personal", Boolean, nullable=False, server_default="false"),
    # White-label branding used by embeds and share pages (Agency plan).
    Column("brand_name", String(120)),
    Column("brand_accent", String(16)),
    Column("brand_logo_url", String(500)),
    # Billing
    Column("plan", String(20), nullable=False, server_default="free"),
    Column("stripe_customer_id", String(100)),
    Column("stripe_subscription_id", String(100)),
    Column("subscription_status", String(30)),
    Column("current_period_end", DateTime(timezone=True)),
    Column("created_at", DateTime(timezone=True), nullable=False),
)

workspace_members = Table(
    "workspace_members", metadata,
    Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
    Column("user_id", String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("role", String(10), nullable=False),  # owner | editor | viewer
    Column("created_at", DateTime(timezone=True), nullable=False),
    PrimaryKeyConstraint("workspace_id", "user_id"),
)
Index("ix_members_user", workspace_members.c.user_id)

invitations = Table(
    "invitations", metadata,
    Column("id", String(36), primary_key=True),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
    Column("email", String(320)),
    Column("role", String(10), nullable=False),
    Column("invited_by", String(36), ForeignKey("users.id", ondelete="SET NULL")),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("accepted_at", DateTime(timezone=True)),
    Column("accepted_by", String(36)),
)

# Sign-in with Google / Microsoft
identities = Table(
    "identities", metadata,
    Column("provider", String(20), nullable=False),
    Column("subject", String(255), nullable=False),
    Column("user_id", String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
    Column("email", String(320)),
    Column("created_at", DateTime(timezone=True), nullable=False),
    PrimaryKeyConstraint("provider", "subject"),
)

# Short-lived records for the OAuth round trip (state) and the one-time login code.
oauth_states = Table(
    "oauth_states", metadata,
    Column("id", String(64), primary_key=True),  # state value, or sha256 of a login code
    Column("kind", String(10), nullable=False),  # state | code
    Column("data", JSONType, nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
)

# ---------------------------------------------------------------------------
# Project history, sharing, comments, audit
# ---------------------------------------------------------------------------
project_versions = Table(
    "project_versions", metadata,
    Column("id", String(36), primary_key=True),
    Column("project_id", String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("name", String(200), nullable=False),
    Column("state", JSONType, nullable=False),
    Column("created_by", String(36)),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("label", String(120)),
)
Index("ix_versions_project", project_versions.c.project_id, project_versions.c.created_at)

share_links = Table(
    "share_links", metadata,
    Column("id", String(36), primary_key=True),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("token_hint", String(12), nullable=False),  # first characters, to tell links apart
    Column("project_id", String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("created_by", String(36)),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("expires_at", DateTime(timezone=True)),
    Column("revoked", Boolean, nullable=False, server_default="false"),
    Column("views", Integer, nullable=False, server_default="0"),
    Column("allow_comments", Boolean, nullable=False, server_default="false"),
)

comments = Table(
    "comments", metadata,
    Column("id", String(36), primary_key=True),
    Column("project_id", String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("chart_id", String(80)),  # empty = about the whole dashboard
    Column("user_id", String(36), ForeignKey("users.id", ondelete="SET NULL")),
    Column("author_name", String(120)),  # for comments left through a share link
    Column("body", String(4000), nullable=False),
    Column("resolved", Boolean, nullable=False, server_default="false"),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_comments_project", comments.c.project_id, comments.c.created_at)

audit_log = Table(
    "audit_log", metadata,
    Column("id", BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True),
    Column("workspace_id", String(36)),
    Column("user_id", String(36)),
    Column("action", String(60), nullable=False),
    Column("target_type", String(30)),
    Column("target_id", String(80)),
    Column("detail", JSONType),
    Column("ip", String(64)),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ix_audit_workspace", audit_log.c.workspace_id, audit_log.c.created_at)
Index("ix_audit_user", audit_log.c.user_id, audit_log.c.created_at)

# ---------------------------------------------------------------------------
# Live data, metrics, schedules, alerts, e-mail
# ---------------------------------------------------------------------------
data_sources = Table(
    "data_sources", metadata,
    Column("id", String(36), primary_key=True),
    Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
    Column("created_by", String(36)),
    Column("name", String(120), nullable=False),
    Column("kind", String(20), nullable=False),  # see services/connectors.py
    Column("config", String(20000), nullable=False),  # encrypted JSON (credentials)
    Column("options", JSONType, nullable=False),  # non-secret settings: query, resource, sheet…
    Column("schedule", String(10), nullable=False, server_default="manual"),  # manual|hourly|daily|weekly
    Column("next_run_at", DateTime(timezone=True)),
    Column("last_run_at", DateTime(timezone=True)),
    Column("last_status", String(10)),  # ok | error
    Column("last_error", String(1000)),
    Column("last_rows", Integer),
    Column("created_at", DateTime(timezone=True), nullable=False),
)

metrics = Table(
    "metrics", metadata,
    Column("id", String(36), primary_key=True),
    Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
    Column("name", String(120), nullable=False),
    Column("description", String(1000)),
    Column("column", String(200), nullable=False),
    Column("agg", String(20), nullable=False),
    Column("filters", JSONType, nullable=False),
    Column("value_format", String(20), nullable=False, server_default="number"),
    Column("currency", String(8)),
    Column("created_by", String(36)),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
Index("ux_metrics_workspace_name", metrics.c.workspace_id, metrics.c.name, unique=True)

report_schedules = Table(
    "report_schedules", metadata,
    Column("id", String(36), primary_key=True),
    Column("project_id", String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("recipients", JSONType, nullable=False),
    Column("frequency", String(10), nullable=False),  # daily | weekly | monthly
    Column("weekday", Integer, nullable=False, server_default="0"),  # 0 = Monday (weekly)
    Column("hour", Integer, nullable=False, server_default="8"),  # UTC
    Column("language", String(4), nullable=False, server_default="en"),
    Column("enabled", Boolean, nullable=False, server_default="true"),
    Column("next_run_at", DateTime(timezone=True), nullable=False),
    Column("last_sent_at", DateTime(timezone=True)),
    Column("created_by", String(36)),
    Column("created_at", DateTime(timezone=True), nullable=False),
)

alerts = Table(
    "alerts", metadata,
    Column("id", String(36), primary_key=True),
    Column("project_id", String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
    Column("chart_id", String(80), nullable=False),
    Column("name", String(200), nullable=False),
    Column("condition", String(12), nullable=False),  # above | below | change_pct | anomaly
    Column("threshold", JSONType),  # number (or null for anomaly)
    Column("recipients", JSONType, nullable=False),
    Column("enabled", Boolean, nullable=False, server_default="true"),
    Column("last_value", JSONType),
    Column("last_checked_at", DateTime(timezone=True)),
    Column("last_triggered_at", DateTime(timezone=True)),
    Column("created_by", String(36)),
    Column("created_at", DateTime(timezone=True), nullable=False),
)

outbox = Table(
    "outbox", metadata,
    Column("id", String(36), primary_key=True),
    Column("workspace_id", String(36)),
    Column("to_addr", String(320), nullable=False),
    Column("subject", String(300), nullable=False),
    Column("html", String(500000), nullable=False),
    Column("text", String(100000), nullable=False),
    Column("status", String(10), nullable=False, server_default="pending"),  # pending|sent|failed|logged
    Column("attempts", Integer, nullable=False, server_default="0"),
    Column("error", String(1000)),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("sent_at", DateTime(timezone=True)),
)

billing_events = Table(
    "billing_events", metadata,
    Column("id", String(100), primary_key=True),  # Stripe event id (idempotency)
    Column("type", String(80), nullable=False),
    Column("received_at", DateTime(timezone=True), nullable=False),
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
    import datalab.tables  # noqa: F401  (registers the lab_* tables on metadata)
    metadata.create_all(engine)
    _migrate()
    _import_legacy_sqlite()
    log.info("Database ready (%s)", engine.dialect.name)


# Columns added after a table was first created: create_all() does not alter tables.
_MIGRATIONS = [
    ("projects", "workspace_id", "VARCHAR(36) REFERENCES workspaces(id) ON DELETE CASCADE"),
    ("projects", "data_source_id", "VARCHAR(36) REFERENCES data_sources(id) ON DELETE SET NULL"),
    ("projects", "has_snapshot", "BOOLEAN NOT NULL DEFAULT false"),
    ("embeds", "project_id", "VARCHAR(36)"),
    ("embeds", "table_key", "VARCHAR(200)"),
    ("embeds", "filter_secret", "VARCHAR(500)"),
    ("embeds", "filter_columns", "JSONB"),
]


def _migrate() -> None:
    insp = inspect(engine)
    from datalab.tables import LAB_MIGRATIONS
    with engine.begin() as c:
        for table, column, ddl in _MIGRATIONS + LAB_MIGRATIONS:
            if column in {col["name"] for col in insp.get_columns(table)}:
                continue
            if engine.dialect.name == "sqlite":
                ddl = ddl.replace("JSONB", "JSON").split(" REFERENCES")[0]
            c.execute(text(f'ALTER TABLE {table} ADD COLUMN "{column}" {ddl}'))
            log.info("Added column %s.%s", table, column)
    _backfill_workspaces()


def _backfill_workspaces() -> None:
    """Give every user a personal workspace and move their older projects into it."""
    import uuid
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    with engine.begin() as c:
        orphans = c.execute(
            select(users.c.id, users.c.email).where(
                ~users.c.id.in_(select(workspace_members.c.user_id))
            )
        ).all()
        for uid, email in orphans:
            ws_id = str(uuid.uuid4())
            c.execute(workspaces.insert().values(id=ws_id, name="Personal", owner_id=uid, personal=True,
                                                 plan="free", created_at=now))
            c.execute(workspace_members.insert().values(workspace_id=ws_id, user_id=uid, role="owner", created_at=now))
        # Projects created before workspaces existed belong to their creator's personal workspace.
        rows = c.execute(select(projects.c.id, projects.c.user_id).where(projects.c.workspace_id.is_(None))).all()
        for pid, uid in rows:
            ws = c.execute(
                select(workspaces.c.id).where(workspaces.c.owner_id == uid, workspaces.c.personal.is_(True))
            ).scalar()
            if ws:
                c.execute(projects.update().where(projects.c.id == pid).values(workspace_id=ws))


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


def iso(v):
    """ISO 8601 for API responses. SQLite returns naive datetimes; they are UTC, so say so,
    otherwise browsers read them as local time."""
    if isinstance(v, _dt):
        return (v if v.tzinfo else v.replace(tzinfo=_tz.utc)).isoformat()
    return v
