"""Request and response models for the Data Lab API. (Blueprint IR models arrive in phase 1.)"""
from __future__ import annotations

import re
from typing import Any, Dict, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from config import settings

_ACCOUNT = re.compile(r"^\d{12}$")
_ROLE_ARN = re.compile(r"^arn:aws(?:-[a-z]+)*:iam::(\d{12}):role/[\w+=,.@/-]{1,512}$")


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


class ConnectionCreate(Body):
    provider: Literal["aws", "gcp", "azure"] = "aws"
    mode: Literal["byo", "managed"] = "byo"
    name: str = Field(..., min_length=1, max_length=120)
    account_id: str
    region: str
    read_role_arn: str
    deploy_role_arn: str

    @field_validator("name", "account_id", "region", "read_role_arn", "deploy_role_arn")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def _check(self) -> "ConnectionCreate":
        if self.provider != "aws":
            raise ValueError("Only AWS can be connected for now. Google Cloud and Azure are coming later.")
        if self.mode != "byo":
            raise ValueError("Managed accounts are not available yet: connect your own AWS account.")
        if not _ACCOUNT.match(self.account_id):
            raise ValueError("The AWS account id is the 12-digit number shown in the stack outputs.")
        if self.region not in settings.lab_regions:
            raise ValueError(f"Region must be one of: {', '.join(settings.lab_regions)}.")
        for label, arn in (("read", self.read_role_arn), ("deploy", self.deploy_role_arn)):
            m = _ROLE_ARN.match(arn)
            if not m:
                raise ValueError(f"The {label} role ARN looks like arn:aws:iam::123456789012:role/AgentBIRead.")
            if m.group(1) != self.account_id:
                raise ValueError(f"The {label} role belongs to account {m.group(1)}, not {self.account_id}.")
        return self


def connection_out(row: Dict[str, Any], datasets: int = 0) -> Dict[str, Any]:
    """Public view of a connection. auth_config (role ARNs, ExternalId) is never included."""
    from db import iso
    return {
        "id": row["id"], "provider": row["provider"], "mode": row["mode"], "name": row["name"],
        "account_ref": row["account_ref"], "region": row["region"], "status": row["status"],
        "last_verified_at": iso(row["last_verified_at"]), "last_error": row["last_error"],
        "last_check": row["last_check"] or None, "datasets": int(datasets),
        "created_at": iso(row["created_at"]),
    }


class VerifyResult(BaseModel):
    ok: bool
    connection: Dict[str, Any]
    buckets: Optional[int] = None
    databases: Optional[int] = None
    error: Optional[str] = None
