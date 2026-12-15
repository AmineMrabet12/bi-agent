"""Encryption for secrets stored in the database (data-source credentials, embed keys).

Key: DATA_ENCRYPTION_KEY (a Fernet key) if set, otherwise derived from AUTH_SECRET.
Rotating AUTH_SECRET without setting DATA_ENCRYPTION_KEY makes stored credentials
unreadable, so production deployments should set DATA_ENCRYPTION_KEY explicitly.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException

import auth


def _key() -> bytes:
    explicit = os.getenv("DATA_ENCRYPTION_KEY", "").strip()
    if explicit:
        return explicit.encode()
    digest = hashlib.sha256(b"agent-bi/data-encryption/v1|" + auth._SECRET.encode()).digest()
    return base64.urlsafe_b64encode(digest)


_fernet = Fernet(_key())


def encrypt(value: Any) -> str:
    return _fernet.encrypt(json.dumps(value).encode()).decode()


def decrypt(token: str) -> Any:
    try:
        return json.loads(_fernet.decrypt(token.encode()))
    except (InvalidToken, ValueError):
        raise HTTPException(status_code=500, detail="Stored credentials can no longer be read. Re-enter them.")
