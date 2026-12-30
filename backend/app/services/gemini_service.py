"""Server-side Gemini service using structured JSON schemas for ambiguous synthesis."""

from __future__ import annotations

import json
import logging
from typing import Any

from app.config import Settings

logger = logging.getLogger(__name__)


def _try_client(settings: Settings):
    if not settings.gemini_api_key:
        return None
    try:
        from google import genai  # type: ignore

        return genai.Client(api_key=settings.gemini_api_key)
    except Exception as exc:
        logger.warning("Gemini SDK unavailable: %s", exc)
        return None


def classify_ambiguous_thread(
    settings: Settings,
    *,
    subject: str,
    sender_email: str,
    snippet: str,
    vip_senders: list[str],
) -> dict[str, Any] | None:
    """Use Gemini structured JSON only for ambiguous threads when API key is configured."""
    client = _try_client(settings)
    if client is None:
        return None

    schema = {
        "type": "object",
        "properties": {
            "bucket": {
                "type": "string",
                "enum": ["action_needed", "waiting_on_reply", "fyi_newsletter", "quarantine"],
            },
            "reason": {"type": "string"},
            "priority_score": {"type": "integer"},
        },
        "required": ["bucket", "reason", "priority_score"],
    }

    prompt = (
        "Classify this email thread into one bucket: action_needed, waiting_on_reply, "
        "fyi_newsletter, or quarantine.\n"
        f"VIP senders: {', '.join(vip_senders)}\n"
        f"From: {sender_email}\nSubject: {subject}\nSnippet: {snippet}"
    )

    try:
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "response_schema": schema,
            },
        )
        text = getattr(response, "text", None) or ""
        return json.loads(text) if text else None
    except Exception as exc:
        logger.warning("Gemini classification call failed: %s", exc)
        return None


def synthesize_briefing_narrative(
    settings: Settings,
    *,
    action_count: int,
    waiting_count: int,
    quarantine_count: int,
    conflict_count: int,
    top_priorities: list[str],
    watcher_highlights: list[str],
    tone_rules: str,
) -> str:
    """Generate a concise morning briefing summary using Gemini when available."""
    fallback = (
        f"You have {action_count} action-needed thread(s), {waiting_count} waiting on reply, "
        f"and {quarantine_count} low-value item(s) isolated in the Noise Vault. "
        f"{conflict_count} calendar conflict(s) detected today. "
        f"Focus first on: {'; '.join(top_priorities[:3]) or 'clearing overdue follow-ups'}."
    )
    client = _try_client(settings)
    if client is None:
        return fallback

    prompt = (
        "Write a crisp 2-3 sentence executive morning briefing (no markdown bullets, no hype). "
        f"Tone rules: {tone_rules}\n"
        f"Stats: action_needed={action_count}, waiting_on_reply={waiting_count}, "
        f"quarantine={quarantine_count}, conflicts={conflict_count}\n"
        f"Top priorities: {top_priorities}\n"
        f"Watcher highlights: {watcher_highlights}"
    )

    try:
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
        )
        text = (getattr(response, "text", None) or "").strip()
        return text or fallback
    except Exception as exc:
        logger.warning("Gemini briefing synthesis failed: %s", exc)
        return fallback
