"""Data Lab tables (prefix lab_), on the shared db.metadata so init_db() creates them.

Every row belongs to a workspace, directly (workspace_id) or through its parent row.
Secrets never sit in plain text: cloud auth settings are encrypted with crypto.encrypt.
"""
from __future__ import annotations

from sqlalchemy import (
    BigInteger, Boolean, Column, DateTime, Float, ForeignKey, Index, Integer, Numeric, PrimaryKeyConstraint,
    String, Table, Text,
)

from db import JSONType, metadata


def _id() -> Column:
    return Column("id", String(36), primary_key=True)


def _ts(name: str = "created_at", nullable: bool = False) -> Column:
    return Column(name, DateTime(timezone=True), nullable=nullable)


def _fk(name: str, target: str, nullable: bool = False, ondelete: str = "CASCADE") -> Column:
    return Column(name, String(36), ForeignKey(target, ondelete=ondelete), nullable=nullable)


# Per-workspace Data Lab settings. The AWS ExternalId must exist before any connection,
# because the user pastes it into the CloudFormation stack that creates the roles.
lab_workspace_settings = Table(
    "lab_workspace_settings", metadata,
    Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True),
    Column("aws_external_id", Text),  # encrypted
    _ts(),
)

lab_cloud_connections = Table(
    "lab_cloud_connections", metadata,
    _id(),
    _fk("workspace_id", "workspaces.id"),
    Column("provider", String(10), nullable=False),          # aws | gcp | azure
    Column("mode", String(10), nullable=False),              # managed | byo
    Column("name", String(120), nullable=False),
    Column("account_ref", String(120), nullable=False),      # AWS account id / GCP project / Azure subscription
    Column("region", String(40), nullable=False),
    Column("auth_config", Text, nullable=False),             # encrypted: role ARNs, ExternalId, WIF/Entra ids; never keys
    Column("status", String(12), nullable=False),            # pending | connected | error | managed
    _ts("last_verified_at", nullable=True),
    Column("last_error", String(500)),
    Column("last_check", JSONType),                          # what verify found (counts, permissions)
    _fk("created_by", "users.id", nullable=True, ondelete="SET NULL"),
    _ts(),
    Index("ix_lab_conn_ws", "workspace_id"),
)

lab_managed_tenants = Table(
    "lab_managed_tenants", metadata,
    _id(),
    _fk("connection_id", "lab_cloud_connections.id"),
    Column("aws_account_id", String(20)),
    Column("ou_id", String(80)),
    Column("baseline_version", String(20)),
    Column("monthly_budget_eur", Numeric(12, 2)),
    Column("state", String(12), nullable=False),             # provisioning | active | suspended | closed
    _ts(),
)

lab_datasets = Table(
    "lab_datasets", metadata,
    _id(),
    _fk("connection_id", "lab_cloud_connections.id"),
    Column("service", String(30), nullable=False),           # s3_prefix | glue_table | bigquery_table | adls_path ...
    Column("uri", String(1000), nullable=False),
    Column("schema_json", JSONType),
    Column("format", String(30)),
    Column("size_bytes", BigInteger),
    Column("object_count", BigInteger),
    Column("row_estimate", BigInteger),
    _ts("discovered_at"),
    Index("ix_lab_datasets_conn", "connection_id"),
)

lab_threads = Table(
    "lab_threads", metadata,
    _id(),
    _fk("workspace_id", "workspaces.id"),
    Column("title", String(200), nullable=False),
    _fk("created_by", "users.id", nullable=True, ondelete="SET NULL"),
    _ts(),
    _ts("updated_at"),
    Index("ix_lab_threads_ws", "workspace_id"),
)

lab_blueprints = Table(
    "lab_blueprints", metadata,
    _id(),
    _fk("workspace_id", "workspaces.id"),
    _fk("thread_id", "lab_threads.id", nullable=True, ondelete="SET NULL"),
    _fk("connection_id", "lab_cloud_connections.id", nullable=True, ondelete="SET NULL"),
    Column("name", String(200), nullable=False),
    Column("slug", String(80), nullable=False),
    Column("kind", String(20), nullable=False),              # pipeline | lake | warehouse | ml
    Column("current_version_id", String(36)),                # no FK: versions reference blueprints
    Column("status", String(12), nullable=False),            # draft | proposed | approved | deployed | drifted | destroyed
    _ts(),
    Index("ix_lab_blueprints_ws", "workspace_id"),
)

lab_blueprint_versions = Table(
    "lab_blueprint_versions", metadata,
    _id(),
    _fk("blueprint_id", "lab_blueprints.id"),
    Column("version", Integer, nullable=False),
    Column("ir", JSONType, nullable=False),
    Column("ir_hash", String(64), nullable=False),
    Column("terraform_bundle_uri", String(500)),
    Column("policy_findings", JSONType),
    Column("status", String(12), nullable=False),            # draft | proposed | approved | superseded
    _fk("approved_by", "users.id", nullable=True, ondelete="SET NULL"),
    _ts("approved_at", nullable=True),
    Column("approval", JSONType),                            # budget cap, pause_on_cap, confirmation, accepted destroys
    _ts(),
    Index("ix_lab_versions_bp", "blueprint_id", "version", unique=True),
)

lab_messages = Table(
    "lab_messages", metadata,
    _id(),
    _fk("thread_id", "lab_threads.id"),
    Column("role", String(10), nullable=False),              # user | agent | tool
    Column("content", JSONType, nullable=False),             # text, tool calls/results, ui hints
    _fk("blueprint_version_id", "lab_blueprint_versions.id", nullable=True, ondelete="SET NULL"),
    _ts(),
    Index("ix_lab_messages_thread", "thread_id", "created_at"),
)

lab_cost_estimates = Table(
    "lab_cost_estimates", metadata,
    _id(),
    _fk("version_id", "lab_blueprint_versions.id"),
    Column("currency", String(3), nullable=False),
    Column("monthly_low", Numeric(14, 2), nullable=False),
    Column("monthly_expected", Numeric(14, 2), nullable=False),
    Column("monthly_high", Numeric(14, 2), nullable=False),
    Column("one_time", Numeric(14, 2), nullable=False, server_default="0"),
    Column("assumptions", JSONType),
    _ts("price_snapshot_at", nullable=True),
    _ts(),
)

lab_cost_lines = Table(
    "lab_cost_lines", metadata,
    _id(),
    _fk("estimate_id", "lab_cost_estimates.id"),
    Column("service", String(60), nullable=False),
    Column("resource_key", String(200), nullable=False),
    Column("usage_unit", String(60)),
    Column("quantity", Float),
    Column("unit_price", Numeric(18, 8)),
    Column("monthly", Numeric(14, 2), nullable=False),
    Column("sizing_note", String(300)),
)

lab_runs = Table(
    "lab_runs", metadata,
    _id(),
    _fk("version_id", "lab_blueprint_versions.id"),
    Column("action", String(10), nullable=False),            # plan | apply | destroy
    Column("state", String(24), nullable=False),             # queued | planning | awaiting_reapproval | applying | ...
    Column("plan_summary", JSONType),
    Column("plan_hash", String(64)),
    Column("log_uri", String(500)),
    Column("error", Text),
    _fk("started_by", "users.id", nullable=True, ondelete="SET NULL"),
    _ts("started_at", nullable=True),
    _ts("finished_at", nullable=True),
    Index("ix_lab_runs_version", "version_id"),
)

lab_run_events = Table(
    "lab_run_events", metadata,
    _id(),
    _fk("run_id", "lab_runs.id"),
    Column("seq", Integer, nullable=False),
    _ts("ts"),
    Column("level", String(10), nullable=False),
    Column("step", String(40)),
    Column("message", Text, nullable=False),
    Index("ix_lab_run_events_run", "run_id", "seq", unique=True),
)

lab_resources = Table(
    "lab_resources", metadata,
    _id(),
    _fk("connection_id", "lab_cloud_connections.id"),
    _fk("blueprint_id", "lab_blueprints.id", nullable=True, ondelete="SET NULL"),
    _fk("run_id", "lab_runs.id", nullable=True, ondelete="SET NULL"),
    Column("tf_address", String(300), nullable=False),
    Column("service", String(60), nullable=False),
    Column("native_id", String(500)),
    Column("tags", JSONType),
    Column("actual_cost_mtd", Numeric(14, 2)),
    Column("state", String(10), nullable=False),             # live | drifted | destroyed
    _ts("updated_at"),
)

lab_prices = Table(
    "lab_prices", metadata,
    Column("provider", String(10), nullable=False),
    Column("region", String(40), nullable=False),
    Column("service", String(60), nullable=False),
    Column("sku", String(120), nullable=False),
    Column("usage_unit", String(60), nullable=False),
    Column("unit_price", Numeric(18, 8), nullable=False),
    Column("currency", String(3), nullable=False),
    _ts("fetched_at"),
    PrimaryKeyConstraint("provider", "region", "sku"),
)

# Columns added to lab_* tables after their first release: (table, column, DDL), applied by db._migrate().
LAB_MIGRATIONS: list = []
