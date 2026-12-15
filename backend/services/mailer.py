"""Outgoing e-mail through an outbox table.

queue() stores a message; process_outbox() (run by the scheduler) sends pending
messages over SMTP. Without SMTP settings, messages are marked "logged" and kept,
so nothing is lost and development needs no mail server.
"""
from __future__ import annotations

import html as _html
import logging
import smtplib
import ssl
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr
from typing import List, Optional

from sqlalchemy import select, update

import db
from config import settings

log = logging.getLogger("agent_bi.mail")
O = db.outbox
MAX_ATTEMPTS = 5


def _now() -> datetime:
    return datetime.now(timezone.utc)


def esc(s: str) -> str:
    return _html.escape(str(s or ""), quote=True)


def simple_html(title: str, body: str, cta_label: str = "", cta_url: str = "", accent: str = "") -> str:
    accent = accent or settings.brand_accent or "#4f46e5"
    button = (f'<p style="margin:28px 0 0"><a href="{esc(cta_url)}" style="background:{esc(accent)};color:#fff;'
              f'padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">{esc(cta_label)}</a></p>'
              if cta_label and cta_url else "")
    return wrap(f'<h1 style="font-size:20px;margin:0 0 12px">{esc(title)}</h1>'
                f'<p style="margin:0;color:#3f3f46;line-height:1.6">{esc(body)}</p>{button}')


def wrap(inner_html: str, brand: str = "") -> str:
    brand = brand or settings.brand_name
    return (
        '<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#18181b">'
        '<div style="max-width:640px;margin:0 auto;padding:32px 16px">'
        f'<div style="font-weight:700;font-size:14px;margin-bottom:16px">{esc(brand)}</div>'
        f'<div style="background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:28px">{inner_html}</div>'
        '<p style="font-size:12px;color:#a1a1aa;margin-top:16px">You receive this e-mail because of a setting in your workspace.</p>'
        '</div></body></html>'
    )


def _strip(html_text: str) -> str:
    import re

    return re.sub(r"\s+\n", "\n", re.sub(r"<[^>]+>", " ", html_text)).strip()


def queue(to: str | List[str], subject: str, html_body: str, text: Optional[str] = None,
          workspace_id: Optional[str] = None) -> List[str]:
    ids = []
    with db.engine.begin() as c:
        for addr in ([to] if isinstance(to, str) else to):
            addr = addr.strip()
            if not addr:
                continue
            mid = str(uuid.uuid4())
            c.execute(O.insert().values(id=mid, workspace_id=workspace_id, to_addr=addr, subject=subject[:300],
                                        html=html_body, text=text or _strip(html_body), status="pending",
                                        attempts=0, created_at=_now()))
            ids.append(mid)
    return ids


def _send(msg_row) -> None:
    msg = EmailMessage()
    msg["Subject"] = msg_row["subject"]
    msg["From"] = formataddr((settings.brand_name, settings.smtp_from or settings.smtp_user))
    msg["To"] = msg_row["to_addr"]
    msg.set_content(msg_row["text"])
    msg.add_alternative(msg_row["html"], subtype="html")
    if settings.smtp_port == 465:
        with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, context=ssl.create_default_context(), timeout=20) as s:
            if settings.smtp_user:
                s.login(settings.smtp_user, settings.smtp_password)
            s.send_message(msg)
    else:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
            if settings.smtp_starttls:
                s.starttls(context=ssl.create_default_context())
            if settings.smtp_user:
                s.login(settings.smtp_user, settings.smtp_password)
            s.send_message(msg)


def process_outbox(batch: int = 50) -> int:
    with db.engine.connect() as c:
        rows = c.execute(select(O).where(O.c.status == "pending").order_by(O.c.created_at).limit(batch)).mappings().all()
    done = 0
    for r in rows:
        if not settings.smtp_host:
            log.info("E-mail not sent (SMTP not configured): to=%s subject=%r", r["to_addr"], r["subject"])
            status, error = "logged", None
        else:
            try:
                _send(r)
                status, error = "sent", None
            except Exception as e:  # noqa: BLE001
                status = "failed" if r["attempts"] + 1 >= MAX_ATTEMPTS else "pending"
                error = str(e)[:1000]
                log.warning("E-mail to %s failed: %s", r["to_addr"], e)
        with db.engine.begin() as c:
            c.execute(update(O).where(O.c.id == r["id"]).values(
                status=status, error=error, attempts=r["attempts"] + 1,
                sent_at=_now() if status in ("sent", "logged") else None))
        done += 1
    return done
