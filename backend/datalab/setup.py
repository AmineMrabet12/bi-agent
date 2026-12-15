"""AWS connect flow: the per-workspace ExternalId, the CloudFormation template and its quick-create link."""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict
from urllib.parse import urlencode

from fastapi import HTTPException

from config import settings
from context import Ctx
from datalab.connections import external_id

TEMPLATE = Path(__file__).resolve().parents[2] / "infra" / "connect" / "aws-byo.yaml"
STACK_NAME = "AgentBI-DataLab-Access"


def _platform_account() -> str:
    account = settings.lab_aws_platform_account_id.strip()
    if not account:
        raise HTTPException(status_code=503, detail="Data Lab is not configured on this server yet "
                                                     "(LAB_AWS_PLATFORM_ACCOUNT_ID). Ask your administrator.")
    return account


def aws_setup(ctx: Ctx) -> Dict[str, Any]:
    ext = external_id(ctx)
    account = settings.lab_aws_platform_account_id.strip()
    region = settings.lab_regions[0] if settings.lab_regions else "eu-west-3"
    quick = None
    if account and settings.lab_aws_template_url:
        params = urlencode({"templateURL": settings.lab_aws_template_url, "stackName": STACK_NAME,
                            "param_PlatformAccountId": account, "param_ExternalId": ext})
        quick = f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}#/stacks/create/review?{params}"
    return {
        "configured": bool(account),
        "external_id": ext,
        "platform_account_id": account or None,
        "stack_name": STACK_NAME,
        "region": region,
        "quick_create_url": quick,
        "template_path": "/api/lab/providers/aws/template",
        "outputs": {"account_id": "AccountId", "read_role_arn": "ReadRoleArn", "deploy_role_arn": "DeployRoleArn"},
    }


def render_template(ctx: Ctx) -> str:
    """The template with this workspace's values as parameter defaults, ready to deploy as is."""
    account = _platform_account()
    text = TEMPLATE.read_text(encoding="utf-8")
    for name, value in (("PlatformAccountId", account), ("ExternalId", external_id(ctx))):
        marker = f"    # agentbi:default {name}"
        if marker not in text:
            raise RuntimeError(f"Template marker for {name} is missing")
        text = text.replace(marker, f'    Default: "{value}"')
    return text
