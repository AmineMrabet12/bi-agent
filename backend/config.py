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

    # --- Database ----------------------------------------------------------
    # PostgreSQL holding users, projects, dashboards, embeds and usage, e.g.
    # postgresql+psycopg2://agentbi:<password>@127.0.0.1:5433/agentbi
    # Empty = a local SQLite file in DATA_DIR (fine for tests, not for production).
    database_url: str = os.getenv("DATABASE_URL", "")

    # --- Auth --------------------------------------------------------------
    # When true, every /api call (except public embeds and config) needs a
    # signed-in user. Recommended for production.
    auth_required: bool = _bool("AUTH_REQUIRED", False)
    # Secret that signs sign-in tokens. Required in production; in development a
    # random one is generated once and kept in DATA_DIR/.auth_secret.
    auth_secret: str = os.getenv("AUTH_SECRET", "")
    auth_token_days: int = _int("AUTH_TOKEN_DAYS", 7)
    # Largest saved project snapshot accepted (dashboards and results, not raw data).
    max_project_mb: int = _int("MAX_PROJECT_MB", 20)

    # --- E-mail (reports, alerts, invitations) -----------------------------
    # Without SMTP_HOST, e-mails are kept in the outbox table and logged, not sent.
    smtp_host: str = os.getenv("SMTP_HOST", "")
    smtp_port: int = _int("SMTP_PORT", 587)
    smtp_user: str = os.getenv("SMTP_USER", "")
    smtp_password: str = os.getenv("SMTP_PASSWORD", "")
    smtp_from: str = os.getenv("SMTP_FROM", "")
    smtp_starttls: bool = _bool("SMTP_STARTTLS", True)

    # --- Billing (Stripe). Without STRIPE_SECRET_KEY, plans are changed by an admin. ---
    stripe_secret_key: str = os.getenv("STRIPE_SECRET_KEY", "")
    stripe_webhook_secret: str = os.getenv("STRIPE_WEBHOOK_SECRET", "")
    stripe_price_pro: str = os.getenv("STRIPE_PRICE_PRO", "")
    stripe_price_agency: str = os.getenv("STRIPE_PRICE_AGENCY", "")
    price_label_pro: str = os.getenv("PRICE_LABEL_PRO", "€29 / month")
    price_label_agency: str = os.getenv("PRICE_LABEL_AGENCY", "€99 / month")

    # --- Sign-in with Google / Microsoft (enabled when the client id is set) ---
    google_client_id: str = os.getenv("GOOGLE_CLIENT_ID", "")
    google_client_secret: str = os.getenv("GOOGLE_CLIENT_SECRET", "")
    microsoft_client_id: str = os.getenv("MICROSOFT_CLIENT_ID", "")
    microsoft_client_secret: str = os.getenv("MICROSOFT_CLIENT_SECRET", "")
    microsoft_tenant: str = os.getenv("MICROSOFT_TENANT", "common")

    # --- Background jobs (data refresh, scheduled reports, alerts, e-mail) ---
    scheduler_enabled: bool = _bool("SCHEDULER_ENABLED", True)
    scheduler_interval_seconds: int = _int("SCHEDULER_INTERVAL_SECONDS", 60)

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

    # --- Data Lab (cloud data infrastructure) -------------------------------
    # The Agent BI AWS account that customers' AgentBIRead/AgentBIDeploy roles trust.
    lab_aws_platform_account_id: str = os.getenv("LAB_AWS_PLATFORM_ACCOUNT_ID", "")
    # Credentials of that account come from the standard AWS chain (AWS_PROFILE, AWS_ACCESS_KEY_ID...,
    # or the instance role); this profile name overrides it when set.
    lab_aws_profile: str = os.getenv("LAB_AWS_PROFILE", "")
    # Public S3 URL of infra/connect/aws-byo.yaml, needed for the one-click CloudFormation link.
    lab_aws_template_url: str = os.getenv("LAB_AWS_TEMPLATE_URL", "")
    lab_regions: List[str] = field(default_factory=lambda: _list("LAB_REGIONS", "eu-west-3"))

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
