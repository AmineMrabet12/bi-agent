"""Cloud connections: create, list, delete, verify; and the per-workspace AWS ExternalId."""
from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError

import audit
import crypto
import db
import plans
from context import Ctx
from datalab import broker
from datalab.schemas import ConnectionCreate, connection_out
from datalab.tables import lab_cloud_connections as CC, lab_datasets as DS, lab_workspace_settings as WS


def _now() -> datetime:
    return datetime.now(timezone.utc)


def external_id(ctx: Ctx) -> str:
    """This workspace's AWS ExternalId, created on first use. Stable, unguessable, per workspace."""
    with db.engine.connect() as c:
        row = c.execute(select(WS.c.aws_external_id).where(WS.c.workspace_id == ctx.workspace_id)).first()
    if row and row[0]:
        return crypto.decrypt(row[0])
    value = "agentbi-" + secrets.token_hex(16)
    try:
        with db.engine.begin() as c:
            c.execute(insert(WS).values(workspace_id=ctx.workspace_id, aws_external_id=crypto.encrypt(value),
                                        created_at=_now()))
            audit.record("lab.external_id.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id,
                         target_type="workspace", target_id=ctx.workspace_id, request=ctx.request, conn=c)
        return value
    except IntegrityError:  # created by a concurrent request: use that one
        with db.engine.connect() as c:
            return crypto.decrypt(c.execute(select(WS.c.aws_external_id)
                                             .where(WS.c.workspace_id == ctx.workspace_id)).scalar_one())


def _get(c, ctx: Ctx, connection_id: str):
    row = c.execute(select(CC).where(CC.c.id == connection_id, CC.c.workspace_id == ctx.workspace_id)).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Connection not found")
    return row


def _dataset_counts(c, ids) -> Dict[str, int]:
    if not ids:
        return {}
    return dict(c.execute(select(DS.c.connection_id, func.count()).where(DS.c.connection_id.in_(ids))
                          .group_by(DS.c.connection_id)).all())


def list_connections(ctx: Ctx):
    with db.engine.connect() as c:
        rows = c.execute(select(CC).where(CC.c.workspace_id == ctx.workspace_id).order_by(CC.c.created_at)).mappings().all()
        counts = _dataset_counts(c, [r["id"] for r in rows])
    return [connection_out(r, counts.get(r["id"], 0)) for r in rows]


def create(ctx: Ctx, req: ConnectionCreate) -> Dict[str, Any]:
    with db.engine.connect() as c:
        count = c.execute(select(func.count()).select_from(CC).where(CC.c.workspace_id == ctx.workspace_id)).scalar() or 0
        dup = c.execute(select(CC.c.id).where(CC.c.workspace_id == ctx.workspace_id, CC.c.provider == req.provider,
                                              CC.c.account_ref == req.account_id)).first()
    plans.check_count(ctx.plan, "lab_connections", count, "cloud connections")
    if dup:
        raise HTTPException(status_code=409, detail="This AWS account is already connected to this workspace.")
    auth = {"read_role_arn": req.read_role_arn, "deploy_role_arn": req.deploy_role_arn,
            "external_id": external_id(ctx)}
    cid = str(uuid.uuid4())
    with db.engine.begin() as c:
        c.execute(insert(CC).values(id=cid, workspace_id=ctx.workspace_id, provider=req.provider, mode=req.mode,
                                    name=req.name, account_ref=req.account_id, region=req.region,
                                    auth_config=crypto.encrypt(auth), status="pending", created_by=ctx.user_id,
                                    created_at=_now()))
        audit.record("lab.connection.create", user_id=ctx.user_id, workspace_id=ctx.workspace_id,
                     target_type="lab_connection", target_id=cid,
                     detail={"provider": req.provider, "mode": req.mode, "account": req.account_id, "region": req.region},
                     request=ctx.request, conn=c)
        row = _get(c, ctx, cid)
    return connection_out(row)


def remove(ctx: Ctx, connection_id: str) -> None:
    with db.engine.begin() as c:
        row = _get(c, ctx, connection_id)
        c.execute(delete(DS).where(DS.c.connection_id == connection_id))  # also cascades on Postgres
        c.execute(delete(CC).where(CC.c.id == connection_id))
        audit.record("lab.connection.delete", user_id=ctx.user_id, workspace_id=ctx.workspace_id,
                     target_type="lab_connection", target_id=connection_id,
                     detail={"provider": row["provider"], "account": row["account_ref"]}, request=ctx.request, conn=c)


def _aws_error(e: Exception, what: str) -> str:
    from botocore.exceptions import ClientError
    if isinstance(e, ClientError):
        code = e.response.get("Error", {}).get("Code", "")
        if "AccessDenied" in code or code == "UnauthorizedOperation":
            return f"The read role is missing the {what} permission. Update the stack to the latest template."
        return f"AWS returned {code or 'an error'} for {what}."
    return f"Could not reach AWS for {what}."


def verify(ctx: Ctx, connection_id: str) -> Dict[str, Any]:
    """Assume the read role (15 min, read-only session policy) and list buckets and Glue databases."""
    from botocore.exceptions import BotoCoreError, ClientError

    with db.engine.connect() as c:
        row = _get(c, ctx, connection_id)
    auth = crypto.decrypt(row["auth_config"])
    buckets: Optional[int] = None
    databases: Optional[int] = None
    error: Optional[str] = None
    try:
        session = broker.assume_role(role_arn=auth["read_role_arn"], external_id=auth["external_id"],
                                     region=row["region"], workspace_id=ctx.workspace_id, purpose="verify",
                                     session_policy=broker.VERIFY_POLICY, duration_seconds=900)
    except broker.BrokerError as e:
        if e.status_code >= 500:
            raise  # the platform's problem, not the connection's: leave its status alone
        error = e.detail
    else:
        try:
            buckets = len(session.client("s3").list_buckets().get("Buckets", []))
        except (ClientError, BotoCoreError) as e:
            error = _aws_error(e, "s3:ListAllMyBuckets")
        if error is None:
            try:
                resp = session.client("glue").get_databases(MaxResults=100)
                databases = len(resp.get("DatabaseList", []))
            except (ClientError, BotoCoreError) as e:
                error = _aws_error(e, "glue:GetDatabases")
    now = _now()
    values: Dict[str, Any] = {"last_verified_at": now, "status": "error" if error else "connected",
                              "last_error": error, "last_check": {"buckets": buckets, "databases": databases}}
    with db.engine.begin() as c:
        c.execute(update(CC).where(CC.c.id == connection_id).values(**values))
        audit.record("lab.connection.verify", user_id=ctx.user_id, workspace_id=ctx.workspace_id,
                     target_type="lab_connection", target_id=connection_id,
                     detail={"ok": error is None, "buckets": buckets, "databases": databases},
                     request=ctx.request, conn=c)
        fresh = _get(c, ctx, connection_id)
        counts = _dataset_counts(c, [connection_id])
    return {"ok": error is None, "connection": connection_out(fresh, counts.get(connection_id, 0)),
            "buckets": buckets, "databases": databases, "error": error}
