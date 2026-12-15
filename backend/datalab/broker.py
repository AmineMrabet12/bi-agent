"""Credential broker: the ONLY module that obtains cloud credentials.

It assumes a customer role with sts:AssumeRole (ExternalId, session at most one hour, and a
session policy that narrows what the session may do) and hands back a CloudSession that can
create service clients. Callers never see the temporary keys. No long-lived customer keys are
ever stored: the platform's own credentials come from the standard AWS chain.

Tests replace CLIENT_FACTORY to return stubbed botocore clients (no network).
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Optional

from fastapi import HTTPException

from config import settings

MAX_SESSION_SECONDS = 3600
_SESSION_NAME = re.compile(r"[^\w+=,.@-]")

# (service, region, credentials or None for the platform's own) -> boto3 client
ClientFactory = Callable[[str, str, Optional[Dict[str, str]]], Any]


def _default_factory(service: str, region: str, creds: Optional[Dict[str, str]]) -> Any:
    import boto3
    from botocore.config import Config

    cfg = Config(retries={"max_attempts": 3, "mode": "standard"}, connect_timeout=10, read_timeout=30)
    if creds is None:
        session = boto3.Session(profile_name=settings.lab_aws_profile or None)
        return session.client(service, region_name=region, config=cfg)
    return boto3.client(service, region_name=region, config=cfg, aws_access_key_id=creds["AccessKeyId"],
                        aws_secret_access_key=creds["SecretAccessKey"], aws_session_token=creds["SessionToken"])


CLIENT_FACTORY: ClientFactory = _default_factory


class BrokerError(HTTPException):
    def __init__(self, message: str, status: int = 400):
        super().__init__(status_code=status, detail=message)


@dataclass
class CloudSession:
    """Scoped, short-lived access to one customer account. Keys stay inside this object."""
    region: str
    expires_at: Any
    _creds: Dict[str, str] = field(repr=False)

    def client(self, service: str) -> Any:
        return CLIENT_FACTORY(service, self.region, self._creds)


def _session_name(workspace_id: str, purpose: str) -> str:
    return _SESSION_NAME.sub("-", f"agentbi-{purpose}-{workspace_id[:8]}")[:64]


def assume_role(*, role_arn: str, external_id: str, region: str, workspace_id: str, purpose: str,
                session_policy: Dict[str, Any], duration_seconds: int = 900) -> CloudSession:
    """Assume a customer role for one purpose. Raises BrokerError with a message for the user."""
    from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError, ProfileNotFound

    if not 900 <= duration_seconds <= MAX_SESSION_SECONDS:
        raise ValueError("Cloud sessions last between 15 minutes and one hour.")
    if not external_id:
        raise ValueError("An ExternalId is required to assume a customer role.")
    try:
        sts = CLIENT_FACTORY("sts", region, None)
        resp = sts.assume_role(
            RoleArn=role_arn, RoleSessionName=_session_name(workspace_id, purpose), ExternalId=external_id,
            DurationSeconds=duration_seconds, Policy=json.dumps(session_policy, separators=(",", ":")),
            Tags=[{"Key": "agentbi:workspace", "Value": workspace_id}, {"Key": "agentbi:purpose", "Value": purpose}],
        )
    except (NoCredentialsError, ProfileNotFound):
        raise BrokerError("The Agent BI platform has no AWS credentials configured. Ask your administrator.", 503)
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        if code in ("AccessDenied", "AccessDeniedException"):
            raise BrokerError("Agent BI could not assume the role. Check that the CloudFormation stack finished, "
                              "that the role ARN is right and that the stack uses this workspace's ExternalId.")
        raise BrokerError(f"AWS refused the request ({code or 'error'}).")
    except BotoCoreError:
        raise BrokerError("Could not reach AWS. Try again in a moment.", 502)
    c = resp["Credentials"]
    return CloudSession(region=region, expires_at=c.get("Expiration"),
                        _creds={k: c[k] for k in ("AccessKeyId", "SecretAccessKey", "SessionToken")})


# Session policy for verify: the effective rights are the intersection with the role's own policy.
VERIFY_POLICY: Dict[str, Any] = {
    "Version": "2012-10-17",
    "Statement": [{"Effect": "Allow", "Action": ["s3:ListAllMyBuckets", "glue:GetDatabases"], "Resource": "*"}],
}
