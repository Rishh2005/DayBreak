"""Deterministic-first thread triage classifier with optional Gemini tie-breaking."""

from __future__ import annotations

import re
from typing import Any

from app.config import Settings
from app.services.gemini_service import classify_ambiguous_thread
from app.services.noise_firewall import score_thread_noise

ACTION_KEYWORD_RE = re.compile(
    r"\b(please|could you|can you|would you|sign-off|review|approve|confirm|deadline|asap|urgent|availability|panel|reply|feedback)\b",
    re.IGNORECASE,
)


def classify_thread_record(
    raw: dict[str, Any],
    *,
    vip_senders: list[str],
    settings: Settings | None = None,
    use_llm_for_ambiguous: bool = False,
) -> dict[str, Any]:
    """Classify a thread into action_needed, waiting_on_reply, fyi_newsletter, or quarantine."""
    sender_email = raw.get("sender_email", "")
    subject = raw.get("subject", "(No subject)")
    snippet = raw.get("snippet", "")
    headers: dict[str, str] = raw.get("headers") or {}
    labels: list[str] = raw.get("labels") or []
    is_from_me = bool(raw.get("is_from_me", False))
    is_unread = bool(raw.get("is_unread", False))

    noise = score_thread_noise(
        sender_email=sender_email,
        subject=subject,
        snippet=snippet,
        headers=headers,
        labels=labels,
        vip_senders=vip_senders,
    )

    is_vip = sender_email.strip().lower() in {v.strip().lower() for v in vip_senders}
    lower_headers = {k.lower(): v for k, v in headers.items()}
    has_list_header = bool(noise.unsubscribe_url or lower_headers.get("list-id"))

    auto_bucket: str
    triage_reason: str
    priority_score = 50
    ambiguous = False

    if is_from_me:
        auto_bucket = "waiting_on_reply"
        triage_reason = "You sent the last message"
        priority_score = 68
    elif noise.should_quarantine:
        auto_bucket = "quarantine"
        triage_reason = f"Firewall score {noise.score}/100 ({noise.category or 'noise'})"
        priority_score = 10
    elif has_list_header and not is_vip:
        auto_bucket = "fyi_newsletter"
        triage_reason = "Unsubscribe / list header detected"
        priority_score = 25
    elif is_vip or ACTION_KEYWORD_RE.search(f"{subject} {snippet}") or "?" in f"{subject} {snippet}":
        auto_bucket = "action_needed"
        if is_vip:
            triage_reason = "VIP sender request"
            priority_score = 96
        else:
            triage_reason = "Direct question or action requested"
            priority_score = 86
    else:
        auto_bucket = "action_needed" if is_unread else "fyi_newsletter"
        triage_reason = "General incoming thread"
        priority_score = 60 if is_unread else 30
        ambiguous = True

    if ambiguous and use_llm_for_ambiguous and settings is not None:
        llm_res = classify_ambiguous_thread(
            settings,
            subject=subject,
            sender_email=sender_email,
            snippet=snippet,
            vip_senders=vip_senders,
        )
        if llm_res and llm_res.get("bucket") in {
            "action_needed",
            "waiting_on_reply",
            "fyi_newsletter",
            "quarantine",
        }:
            auto_bucket = llm_res["bucket"]
            triage_reason = llm_res.get("reason") or triage_reason
            priority_score = int(llm_res.get("priority_score") or priority_score)

    return {
        "id": raw["id"],
        "subject": subject,
        "sender_name": raw.get("sender_name", sender_email or "Unknown"),
        "sender_email": sender_email,
        "snippet": snippet,
        "bucket": auto_bucket,
        "auto_bucket": auto_bucket,
        "triage_reason": triage_reason,
        "priority_score": max(0, min(100, priority_score)),
        "quarantine_score": noise.score,
        "quarantine_category": noise.category,
        "quarantine_signals": noise.signals,
        "unsubscribe_url": noise.unsubscribe_url,
        "is_unread": is_unread,
        "is_in_inbox": bool(raw.get("is_in_inbox", True)),
        "last_activity_ms": int(raw.get("last_activity_ms", 0)),
    }
