"""Thin wrapper around the Anthropic SDK that returns schema-validated JSON."""
from __future__ import annotations

import json
import logging
from typing import Any, Dict, Optional

import anthropic
from fastapi import HTTPException

import storage
from config import settings

log = logging.getLogger("agent_bi.llm")

_FALLBACK_BETA = "server-side-fallback-2026-07-01"

_client: Optional[anthropic.Anthropic] = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        if not settings.anthropic_api_key:
            raise HTTPException(
                status_code=503,
                detail="AI is not configured on this server (missing ANTHROPIC_API_KEY).",
            )
        _client = anthropic.Anthropic(api_key=settings.anthropic_api_key, max_retries=2, timeout=300)
    return _client


def generate_json(
    *,
    system: str,
    prompt: str,
    schema: Dict[str, Any],
    owner: str,
    effort: str = "medium",
    max_tokens: int = 16000,
) -> Any:
    """Ask Claude for a JSON document that conforms to `schema`.

    Structured outputs guarantee the reply parses and matches the schema, so the
    old "strip ```json fences and hope" parsing is gone.
    """
    params: Dict[str, Any] = dict(
        model=settings.claude_model,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}],
        output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
    )
    try:
        if settings.claude_fallbacks:
            response = client().beta.messages.create(
                betas=[_FALLBACK_BETA], fallbacks=settings.claude_fallbacks, **params
            )
        else:
            response = client().messages.create(**params)
    except anthropic.AuthenticationError:
        log.exception("Claude authentication failed")
        raise HTTPException(status_code=503, detail="AI provider rejected the server credentials.")
    except anthropic.RateLimitError:
        raise HTTPException(status_code=429, detail="AI provider is busy. Please retry in a moment.")
    except anthropic.BadRequestError as e:
        log.error("Claude bad request: %s", e)
        raise HTTPException(status_code=502, detail="The AI request was rejected. Please try again.")
    except anthropic.APIStatusError as e:
        log.error("Claude API error %s: %s", e.status_code, e)
        raise HTTPException(status_code=502, detail="The AI provider returned an error. Please try again.")
    except anthropic.APIConnectionError:
        log.exception("Claude connection error")
        raise HTTPException(status_code=504, detail="Could not reach the AI provider. Please try again.")

    usage = getattr(response, "usage", None)
    storage.record_ai_usage(
        owner,
        getattr(usage, "input_tokens", 0) or 0,
        getattr(usage, "output_tokens", 0) or 0,
    )

    if response.stop_reason == "refusal":
        raise HTTPException(status_code=422, detail="The AI declined to process this request.")
    if response.stop_reason == "max_tokens":
        raise HTTPException(status_code=502, detail="The AI response was too long. Try a narrower request.")

    text = next((b.text for b in response.content if getattr(b, "type", None) == "text"), None)
    if text is None:
        raise HTTPException(status_code=502, detail="The AI returned an empty response.")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        log.error("Claude returned non-JSON output: %s", text[:500])
        raise HTTPException(status_code=502, detail="The AI returned an invalid response. Please try again.")
