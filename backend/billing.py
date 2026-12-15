"""Subscriptions with Stripe Checkout and the Stripe customer portal.

Each workspace has its own subscription. Configure STRIPE_SECRET_KEY,
STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PRO and STRIPE_PRICE_AGENCY, and point a Stripe
webhook at /api/billing/webhook with the events checkout.session.completed and
customer.subscription.created / updated / deleted.

Without Stripe keys, plans are changed with:  python backend/manage.py set-plan <workspace-id> pro
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import time
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError

import audit
import db
import plans
from config import settings
from context import Ctx, owner_ctx

router = APIRouter(prefix="/api/billing")
log = logging.getLogger("agent_bi.billing")
W = db.workspaces
TRANSPORT: Optional[httpx.BaseTransport] = None  # tests use httpx.MockTransport
SIGNATURE_TOLERANCE = 300


def enabled() -> bool:
    return bool(settings.stripe_secret_key and settings.stripe_price_pro and settings.stripe_price_agency)


def _price_for(plan: str) -> str:
    return {"pro": settings.stripe_price_pro, "agency": settings.stripe_price_agency}[plan]


def _plan_for_price(price_id: Optional[str]) -> Optional[str]:
    return {settings.stripe_price_pro: "pro", settings.stripe_price_agency: "agency"}.get(price_id or "")


def _stripe(path: str, data: Dict[str, Any]) -> Dict[str, Any]:
    with httpx.Client(transport=TRANSPORT, timeout=20, auth=(settings.stripe_secret_key, "")) as c:
        r = c.post(f"https://api.stripe.com/v1/{path}", data=data)
    if r.status_code >= 400:
        log.warning("Stripe %s failed: %s", path, r.text[:300])
        raise HTTPException(status_code=502, detail="The payment provider could not be reached. Please retry.")
    return r.json()


class Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


@router.get("/plans")
def list_plans():
    labels = {"free": "€0", "pro": settings.price_label_pro, "agency": settings.price_label_agency}
    return {"enabled": enabled(),
            "plans": [{"id": k, **plans.PLANS[k], "price_label": labels[k]} for k in plans.ORDER]}


class CheckoutReq(Body):
    plan: Literal["pro", "agency"]


@router.post("/checkout")
def checkout(req: CheckoutReq, ctx: Ctx = Depends(owner_ctx)):
    if not enabled():
        raise HTTPException(status_code=503, detail="Online payment is not set up on this server.")
    ws = ctx.workspace
    if ws.get("stripe_subscription_id") and ws.get("subscription_status") in ("active", "trialing", "past_due"):
        raise HTTPException(status_code=409, detail="This workspace already has a subscription. Use “Manage billing”.")
    base = settings.public_base_url
    data: Dict[str, Any] = {
        "mode": "subscription",
        "line_items[0][price]": _price_for(req.plan),
        "line_items[0][quantity]": 1,
        "success_url": f"{base}/?billing=success",
        "cancel_url": f"{base}/?billing=cancelled",
        "client_reference_id": ctx.workspace_id,
        "metadata[workspace_id]": ctx.workspace_id,
        "subscription_data[metadata][workspace_id]": ctx.workspace_id,
        "allow_promotion_codes": "true",
    }
    if ws.get("stripe_customer_id"):
        data["customer"] = ws["stripe_customer_id"]
    elif ctx.principal.email:
        data["customer_email"] = ctx.principal.email
    session = _stripe("checkout/sessions", data)
    audit.record("billing.checkout", user_id=ctx.user_id, workspace_id=ctx.workspace_id, detail={"plan": req.plan},
                 request=ctx.request)
    return {"url": session["url"]}


@router.post("/portal")
def portal(ctx: Ctx = Depends(owner_ctx)):
    if not enabled():
        raise HTTPException(status_code=503, detail="Online payment is not set up on this server.")
    if not ctx.workspace.get("stripe_customer_id"):
        raise HTTPException(status_code=400, detail="This workspace has no billing account yet.")
    session = _stripe("billing_portal/sessions", {"customer": ctx.workspace["stripe_customer_id"],
                                                  "return_url": f"{settings.public_base_url}/?billing=portal"})
    return {"url": session["url"]}


# ---------------------------------------------------------------------------
# Webhook
# ---------------------------------------------------------------------------
def verify_signature(payload: bytes, header: str, secret: str, now: Optional[int] = None) -> None:
    parts: Dict[str, list] = {}
    for item in (header or "").split(","):
        k, _, v = item.strip().partition("=")
        parts.setdefault(k, []).append(v)
    try:
        ts = int(parts["t"][0])
    except (KeyError, ValueError):
        raise HTTPException(status_code=400, detail="Bad signature")
    if abs((now or int(time.time())) - ts) > SIGNATURE_TOLERANCE:
        raise HTTPException(status_code=400, detail="Bad signature")
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, sig) for sig in parts.get("v1", [])):
        raise HTTPException(status_code=400, detail="Bad signature")


def _workspace_for(obj: Dict[str, Any]) -> Optional[str]:
    ws_id = (obj.get("metadata") or {}).get("workspace_id") or obj.get("client_reference_id")
    with db.engine.connect() as c:
        if ws_id and c.execute(select(W.c.id).where(W.c.id == ws_id)).scalar():
            return ws_id
        if obj.get("customer"):
            return c.execute(select(W.c.id).where(W.c.stripe_customer_id == obj["customer"])).scalar()
    return None


def apply_event(event: Dict[str, Any]) -> None:
    etype, obj = event.get("type", ""), (event.get("data") or {}).get("object") or {}
    ws_id = _workspace_for(obj)
    if ws_id is None:
        log.info("Stripe event %s for an unknown workspace ignored", etype)
        return
    values: Dict[str, Any] = {}
    if etype == "checkout.session.completed":
        values = {"stripe_customer_id": obj.get("customer"), "stripe_subscription_id": obj.get("subscription")}
    elif etype.startswith("customer.subscription."):
        status = obj.get("status")
        items = ((obj.get("items") or {}).get("data") or [{}])
        plan = _plan_for_price(((items[0] or {}).get("price") or {}).get("id"))
        period_end = obj.get("current_period_end") or (items[0] or {}).get("current_period_end")
        values = {"stripe_customer_id": obj.get("customer"), "stripe_subscription_id": obj.get("id"),
                  "subscription_status": status,
                  "current_period_end": datetime.fromtimestamp(period_end, timezone.utc) if period_end else None}
        if etype == "customer.subscription.deleted" or status in ("canceled", "unpaid", "incomplete_expired"):
            values["plan"] = "free"
        elif status in ("active", "trialing", "past_due") and plan:
            values["plan"] = plan
    else:
        return
    with db.engine.begin() as c:
        c.execute(update(W).where(W.c.id == ws_id).values(**{k: v for k, v in values.items() if v is not None or k == "current_period_end"}))
        audit.record("billing." + etype.split(".")[-1], workspace_id=ws_id,
                     detail={"plan": values.get("plan"), "status": values.get("subscription_status")}, conn=c)


@router.post("/webhook")
async def webhook(request: Request):
    if not settings.stripe_webhook_secret:
        raise HTTPException(status_code=404, detail="Not found")
    payload = await request.body()
    verify_signature(payload, request.headers.get("stripe-signature", ""), settings.stripe_webhook_secret)
    event = json.loads(payload)
    try:
        with db.engine.begin() as c:
            c.execute(insert(db.billing_events).values(id=event["id"], type=event.get("type", ""),
                                                       received_at=datetime.now(timezone.utc)))
    except IntegrityError:
        return {"received": True, "duplicate": True}  # Stripe retries: handle each event once
    try:
        apply_event(event)
    except Exception:
        # Forget the event so Stripe's retry is processed again.
        with db.engine.begin() as c:
            c.execute(db.billing_events.delete().where(db.billing_events.c.id == event["id"]))
        raise
    return {"received": True}
