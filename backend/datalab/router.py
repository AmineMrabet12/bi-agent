"""HTTP API of the Data Lab: /api/lab/*.

Roles follow the rest of the app: viewers read, editors write. Every write is audited.
"""
from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from config import settings
from context import Ctx, editor_ctx, get_ctx
from datalab import connections, setup
from datalab.schemas import ConnectionCreate

router = APIRouter(prefix="/api/lab", tags=["data-lab"])

PROVIDERS: List[Dict[str, Any]] = [
    {
        "id": "aws", "label": "Amazon Web Services", "short": "AWS", "available": True,
        "auth": "Two IAM roles in your account, assumed with an ExternalId unique to this workspace. No access keys are stored.",
        "services": ["S3", "Glue", "Athena", "Lake Formation", "Redshift"],
        "steps": [
            "Launch the CloudFormation stack (or deploy the template yourself).",
            "Paste the account id and the two role ARNs from the stack outputs.",
            "Verify: Agent BI assumes the read role and lists your buckets and Glue databases.",
        ],
        "permissions": {
            "AgentBIRead": ["s3:ListAllMyBuckets", "s3:GetBucketLocation", "s3:ListBucket", "s3:GetObject",
                            "glue:Get*", "athena:Get*", "athena:List*", "lakeformation:GetDataAccess"],
            "AgentBIDeploy": ["S3, Glue, Athena, KMS, EventBridge Scheduler and CloudWatch on agentbi-* resources",
                              "IAM roles named agentbi-* only, always with the AgentBIBoundary permission boundary"],
        },
    },
    {
        "id": "gcp", "label": "Google Cloud", "short": "GCP", "available": False,
        "auth": "Workload Identity Federation: no service-account keys.",
        "services": ["Cloud Storage", "BigQuery", "Dataflow", "Cloud Run"],
        "steps": [], "permissions": {},
    },
    {
        "id": "azure", "label": "Microsoft Azure", "short": "Azure", "available": False,
        "auth": "An Entra app with a federated credential: no client secrets.",
        "services": ["ADLS", "Data Factory", "Synapse"],
        "steps": [], "permissions": {},
    },
]


@router.get("/providers")
def providers(ctx: Ctx = Depends(get_ctx)):
    return {"providers": PROVIDERS, "regions": settings.lab_regions}


@router.get("/providers/aws/setup")
def aws_setup(ctx: Ctx = Depends(editor_ctx)):
    """ExternalId and CloudFormation launch details. Editors only: the ExternalId guards the roles."""
    return setup.aws_setup(ctx)


@router.get("/providers/aws/template")
def aws_template(ctx: Ctx = Depends(editor_ctx)):
    return Response(setup.render_template(ctx), media_type="application/x-yaml",
                    headers={"Content-Disposition": 'attachment; filename="agentbi-aws-access.yaml"',
                             "Cache-Control": "no-store"})


# ---------------------------------------------------------------------------
# Connections
# ---------------------------------------------------------------------------
@router.get("/connections")
def list_connections(ctx: Ctx = Depends(get_ctx)):
    return {"connections": connections.list_connections(ctx)}


@router.post("/connections")
def create_connection(req: ConnectionCreate, ctx: Ctx = Depends(editor_ctx)):
    return connections.create(ctx, req)


@router.delete("/connections/{connection_id}")
def delete_connection(connection_id: str, ctx: Ctx = Depends(editor_ctx)):
    connections.remove(ctx, connection_id)
    return {"deleted": True}


@router.post("/connections/{connection_id}/verify")
async def verify_connection(connection_id: str, ctx: Ctx = Depends(editor_ctx)):
    return await run_in_threadpool(connections.verify, ctx, connection_id)
