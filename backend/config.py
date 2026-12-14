"""Central configuration, read once from the environment.

Every knob a deployment (or a white-label client) may need lives here so the
rest of the code never calls os.getenv directly.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

from dotenv import load_dotenv

load_dotenv()


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


def _list(name: str, default: str = "") -> List[str]:
    return [v.strip() for v in os.getenv(name, default).split(",") if v.strip()]


@dataclass(frozen=True)
class Settings:
    # --- Environment -------------------------------------------------------
    env: str = os.getenv("APP_ENV", "development")  # development | production

    # --- Claude ------------------------------------------------------------
    # ANTHROPIC_API_KEY is the SDK's standard name; CLAUDE_API_KEY is kept for
    # backwards compatibility with existing .env files.
    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY") or os.getenv("CLAUDE_API_KEY") or ""
    claude_model: str = os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5")
    # "default" lets the API re-run a refused request on a fallback model.
    claude_fallbacks: str = os.getenv("CLAUDE_FALLBACKS", "default")

    # --- HTTP / CORS -------------------------------------------------------
    allowed_origins: List[str] = field(
        default_factory=lambda: _list("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    )
    public_base_url: str = os.getenv("PUBLIC_BASE_URL", "http://localhost:3000").rstrip("/")

    # --- Auth --------------------------------------------------------------
    # When true, every /api call (except public embeds and config) needs a
    # valid Supabase access token. Recommended for production.
    auth_required: bool = _bool("AUTH_REQUIRED", False)
    supabase_url: str = (os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or "").rstrip("/")
    supabase_jwt_secret: str = os.getenv("SUPABASE_JWT_SECRET", "")

    # --- Limits ------------------------------------------------------------
    max_upload_mb: int = _int("MAX_UPLOAD_MB", 50)
    max_rows: int = _int("MAX_ROWS", 1_000_000)
    sql_row_limit: int = _int("SQL_ROW_LIMIT", 100_000)
    session_ttl_hours: int = _int("SESSION_TTL_HOURS", 24)
    ai_daily_limit_anonymous: int = _int("AI_DAILY_LIMIT_ANONYMOUS", 40)
    ai_daily_limit_user: int = _int("AI_DAILY_LIMIT_USER", 500)
    rate_limit_per_minute: int = _int("RATE_LIMIT_PER_MINUTE", 120)

    # --- SQL connector safety ---------------------------------------------
    # Comma-separated allowlist of DB hosts. Empty = any public host.
    sql_allowed_hosts: List[str] = field(default_factory=lambda: _list("SQL_ALLOWED_HOSTS"))
    # Self-hosted installs usually need to reach private networks; SaaS should not.
    sql_allow_private_hosts: bool = _bool("SQL_ALLOW_PRIVATE_HOSTS", True)

    # --- Storage -----------------------------------------------------------
    data_dir: Path = Path(os.getenv("DATA_DIR", str(Path(__file__).resolve().parent / ".data")))

    # --- White-label branding (served to the frontend) ---------------------
    brand_name: str = os.getenv("BRAND_NAME", "Agent BI")
    brand_logo_url: str = os.getenv("BRAND_LOGO_URL", "")
    brand_accent: str = os.getenv("BRAND_ACCENT", "#4f46e5")
    brand_support_email: str = os.getenv("BRAND_SUPPORT_EMAIL", "")

    @property
    def is_production(self) -> bool:
        return self.env.lower() == "production"


settings = Settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
