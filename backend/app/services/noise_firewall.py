"""Noise & Quarantine Firewall scoring promotions, cold outreach, receipts, and spam."""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlparse

PROMO_PATTERNS = re.compile(
    r"\b(flash sale|% off|limited time|promo code|discount|black friday|shop now|free trial ends|deal)\b",
    re.IGNORECASE,
)
COLD_OUTREACH_PATTERNS = re.compile(
    r"\b(outbound pipeline|book \d+\+.*demos|quick question about your|open to a quick call|noticed your team is hiring|lead gen|guaranteed roi|b2b outreach)\b",
    re.IGNORECASE,
)
RECEIPT_PATTERNS = re.compile(
    r"\b(your receipt|invoice\s*#?|payment received|paid automatically|order confirmation|billing statement)\b",
    re.IGNORECASE,
)
SPAM_SENDER_PATTERNS = re.compile(
    r"(deals\.|promo@|outbound\.|growthblast|marketing@|offers@)",
    re.IGNORECASE,
)
NEWSLETTER_SENDER_PATTERNS = re.compile(
    r"(newsletter@|digest@|substack\.com|beehiiv\.com|medium\.com|morningbrew\.com)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class QuarantineAssessment:
    score: int
    category: str | None
    signals: list[str]
    unsubscribe_url: str | None
    should_quarantine: bool


def extract_safe_unsubscribe_url(headers: dict[str, str]) -> str | None:
    """Extract only validated https:// (or http://) List-Unsubscribe URLs."""
    raw = ""
    for key, val in headers.items():
        if key.lower() == "list-unsubscribe":
            raw = val
            break
    if not raw:
        return None

    for match in re.finditer(r"<([^>]+)>", raw):
        candidate = match.group(1).strip()
        parsed = urlparse(candidate)
        if parsed.scheme in {"https", "http"} and parsed.netloc:
            # Block loopback or metadata hosts even in extracted headers.
            host = parsed.hostname or ""
            if host in {"localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254"}:
                continue
            return candidate
    return None


def score_thread_noise(
    *,
    sender_email: str,
    subject: str,
    snippet: str,
    headers: dict[str, str],
    labels: list[str],
    vip_senders: list[str],
) -> QuarantineAssessment:
    """Compute a deterministic 0-100 noise/quarantine score."""
    normalized_sender = sender_email.strip().lower()
    vip_set = {v.strip().lower() for v in vip_senders}
    unsub_url = extract_safe_unsubscribe_url(headers)

    # VIP allowlist always bypasses quarantine.
    if normalized_sender in vip_set:
        return QuarantineAssessment(
            score=0,
            category=None,
            signals=["VIP allowlist"],
            unsubscribe_url=unsub_url,
            should_quarantine=False,
        )

    score = 0
    signals: list[str] = []
    category: str | None = None
    text = f"{subject} {snippet}"
    lower_headers = {k.lower(): v for k, v in headers.items()}

    if "CATEGORY_PROMOTIONS" in labels:
        score += 45
        signals.append("Gmail Promotions label")
        category = "promo"

    if lower_headers.get("precedence", "").lower() in {"bulk", "list"}:
        score += 20
        signals.append("Bulk precedence header")

    if lower_headers.get("x-campaign") or lower_headers.get("feedback-id"):
        score += 25
        signals.append("Campaign tracking header")

    if unsub_url:
        score += 15
        signals.append("List-Unsubscribe header")

    if lower_headers.get("auto-submitted", "").lower() == "auto-generated":
        score += 25
        signals.append("Auto-submitted header")

    if SPAM_SENDER_PATTERNS.search(normalized_sender):
        score += 25
        signals.append("Low-reputation marketing sender pattern")

    if PROMO_PATTERNS.search(text):
        score += 30
        signals.append("Promotional offer language")
        category = category or "promo"

    if COLD_OUTREACH_PATTERNS.search(text):
        score += 55
        signals.append("Cold outreach intent detected")
        category = "cold_outreach"

    if RECEIPT_PATTERNS.search(text):
        score += 50
        signals.append("Automated receipt or invoice")
        category = "receipt"

    # Protect legitimate newsletters from aggressive quarantine unless promotional/cold outreach.
    if (
        NEWSLETTER_SENDER_PATTERNS.search(normalized_sender)
        and category not in {"promo", "cold_outreach", "receipt"}
    ):
        score = min(score, 45)

    score = max(0, min(100, score))
    should_quarantine = score >= 60

    return QuarantineAssessment(
        score=score,
        category=category if should_quarantine else None,
        signals=signals,
        unsubscribe_url=unsub_url,
        should_quarantine=should_quarantine,
    )
