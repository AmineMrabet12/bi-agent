"""HTTP API of the Data Lab: /api/lab/*.

Roles follow the rest of the app: viewers read, editors write. Every write is audited.
"""
from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends

from config import settings
from context import Ctx, get_ctx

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
