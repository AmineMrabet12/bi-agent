"""Subscription plans and what each one allows.

Prices live in Stripe (STRIPE_PRICE_PRO / STRIPE_PRICE_AGENCY); this file only
defines limits. -1 means unlimited.
"""
from __future__ import annotations

from typing import Any, Dict

from fastapi import HTTPException

PLANS: Dict[str, Dict[str, Any]] = {
    "free": {
        "label": "Free",
        "ai_daily": 50,
        "projects": 3,
        "members": 1,
        "embeds": 1,
        "data_sources": 1,
        "refresh": ["manual"],
        "schedules": 0,
        "alerts": 0,
        "share_links": 3,
        "filtered_embeds": False,
        "white_label": False,
        "pptx": True,
        # Data Lab
        "lab_connections": 0,
        "lab_blueprints": 0,
        "lab_managed_tenant": False,
    },
    "pro": {
        "label": "Pro",
        "ai_daily": 500,
        "projects": 50,
        "members": 5,
        "embeds": 10,
        "data_sources": 10,
        "refresh": ["manual", "daily", "weekly"],
        "schedules": 20,
        "alerts": 20,
        "share_links": 100,
        "filtered_embeds": False,
        "white_label": False,
        "pptx": True,
        # Data Lab
        "lab_connections": 1,
        "lab_blueprints": 3,
        "lab_managed_tenant": False,
    },
    "agency": {
        "label": "Agency",
        "ai_daily": 2000,
        "projects": -1,
        "members": 25,
        "embeds": 100,
        "data_sources": 50,
        "refresh": ["manual", "hourly", "daily", "weekly"],
        "schedules": 200,
        "alerts": 200,
        "share_links": -1,
        "filtered_embeds": True,
        "white_label": True,
        "pptx": True,
        # Data Lab
        "lab_connections": 10,
        "lab_blueprints": -1,
        "lab_managed_tenant": True,
    },
}

ORDER = ["free", "pro", "agency"]


def limits(plan: str) -> Dict[str, Any]:
    return PLANS.get(plan or "free", PLANS["free"])


def check_count(plan: str, key: str, current: int, what: str) -> None:
    """Refuse creating one more `what` when the plan's limit is reached."""
    cap = limits(plan)[key]
    if cap >= 0 and current >= cap:
        label = limits(plan)["label"]
        detail = (f"{what[:1].upper()}{what[1:]} are not included in the {label} plan. Upgrade to use them."
                  if cap == 0 else f"Your {label} plan allows {cap} {what}. Upgrade to add more.")
        raise HTTPException(status_code=402, detail=detail)


def check_feature(plan: str, key: str, what: str) -> None:
    if not limits(plan)[key]:
        raise HTTPException(status_code=402, detail=f"{what} is not included in the {limits(plan)['label']} plan.")


def check_refresh(plan: str, schedule: str) -> None:
    if schedule not in limits(plan)["refresh"]:
        raise HTTPException(
            status_code=402,
            detail=f"{schedule.capitalize()} refresh is not included in the {limits(plan)['label']} plan.",
        )
