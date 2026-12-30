"""Deterministic fixture datasets for Dry-Run / Simulation Mode and tests."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone


def _now_ms(hours_ago: float = 0) -> int:
    dt = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
    return int(dt.timestamp() * 1000)


def _today_iso(hour: int, minute: int = 0) -> str:
    now = datetime.now(timezone.utc)
    return now.replace(hour=hour, minute=minute, second=0, microsecond=0).isoformat()


def fixture_gmail_threads() -> list[dict]:
    return [
        {
            "id": "thr-001",
            "subject": "Q1 Architecture Review — Need sign-off before 3pm",
            "sender_name": "Elena Vance",
            "sender_email": "elena.vance@acme-eng.com",
            "snippet": "Could you review the service boundary diagram and confirm we can freeze the API contract today?",
            "headers": {"Message-ID": "<msg-001@acme-eng.com>"},
            "labels": ["INBOX", "UNREAD", "IMPORTANT"],
            "is_from_me": False,
            "is_unread": True,
            "is_in_inbox": True,
            "last_activity_ms": _now_ms(1.2),
        },
        {
            "id": "thr-002",
            "subject": "Research Internship Final Panel Availability",
            "sender_name": "Marcus Chen",
            "sender_email": "mchen@northstarlabs.io",
            "snippet": "Would Thursday 10:30am or Friday 2pm work for your 45-minute technical panel?",
            "headers": {"Message-ID": "<msg-002@northstarlabs.io>"},
            "labels": ["INBOX", "UNREAD"],
            "is_from_me": False,
            "is_unread": True,
            "is_in_inbox": True,
            "last_activity_ms": _now_ms(3.5),
        },
        {
            "id": "thr-003",
            "subject": "Re: Seed deck feedback & metrics slide",
            "sender_name": "Priya Nair",
            "sender_email": "priya@foundryvc.com",
            "snippet": "You: Sent over the updated cohort retention chart. Let me know if you want the raw CSV.",
            "headers": {"Message-ID": "<msg-003@foundryvc.com>"},
            "labels": ["SENT"],
            "is_from_me": True,
            "is_unread": False,
            "is_in_inbox": False,
            "last_activity_ms": _now_ms(54.0),
        },
        {
            "id": "thr-004",
            "subject": "The Pragmatic Dispatch #142: Agentic Reliability Patterns",
            "sender_name": "Pragmatic Dispatch",
            "sender_email": "digest@pragmaticdispatch.substack.com",
            "snippet": "Why idempotency keys and human-in-the-loop gates beat autonomous loops in production.",
            "headers": {
                "List-Unsubscribe": "<https://pragmaticdispatch.substack.com/action/unsubscribe?token=abc>",
                "List-ID": "pragmaticdispatch.substack.com",
                "Precedence": "bulk",
            },
            "labels": ["INBOX", "UNREAD", "CATEGORY_UPDATES"],
            "is_from_me": False,
            "is_unread": True,
            "is_in_inbox": True,
            "last_activity_ms": _now_ms(4.0),
        },
        {
            "id": "thr-005",
            "subject": "48-HOUR FLASH SALE: Upgrade your desk setup — 40% off",
            "sender_name": "MonoGear Deals",
            "sender_email": "promo@monogear-deals.com",
            "snippet": "Limited time offer! Shop ergonomic monitor arms and save 40% with code FLASH40.",
            "headers": {
                "List-Unsubscribe": "<https://monogear-deals.com/unsub?u=99>",
                "Precedence": "bulk",
            },
            "labels": ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
            "is_from_me": False,
            "is_unread": True,
            "is_in_inbox": True,
            "last_activity_ms": _now_ms(5.0),
        },
        {
            "id": "thr-006",
            "subject": "Quick question about your outbound pipeline",
            "sender_name": "Tyler Brooks",
            "sender_email": "tyler@growthblast-outbound.co",
            "snippet": "I noticed your team is hiring engineers — we book 20+ qualified demos/mo guaranteed. Open to a quick call?",
            "headers": {"X-Campaign": "cold-q1-wave2"},
            "labels": ["INBOX", "UNREAD"],
            "is_from_me": False,
            "is_unread": True,
            "is_in_inbox": True,
            "last_activity_ms": _now_ms(6.5),
        },
        {
            "id": "thr-007",
            "subject": "Your receipt from CloudCompute Inc. (#INV-88412)",
            "sender_name": "CloudCompute Billing",
            "sender_email": "no-reply@cloudcompute.example",
            "snippet": "Receipt for December 2026 usage: $24.18 paid automatically via card ending 4242.",
            "headers": {"Auto-Submitted": "auto-generated"},
            "labels": ["INBOX", "CATEGORY_UPDATES"],
            "is_from_me": False,
            "is_unread": False,
            "is_in_inbox": True,
            "last_activity_ms": _now_ms(10.0),
        },
    ]


def fixture_calendar_events() -> list[dict]:
    return [
        {
            "id": "evt-001",
            "title": "Morning Architecture Sync",
            "start_iso": _today_iso(10, 0),
            "end_iso": _today_iso(10, 45),
            "calendar_name": "Work",
            "location": "Google Meet",
            "is_deadline": False,
            "attendees": ["elena.vance@acme-eng.com"],
        },
        {
            "id": "evt-002",
            "title": "1:1 Mentor Check-in",
            "start_iso": _today_iso(10, 30),
            "end_iso": _today_iso(11, 15),
            "calendar_name": "Personal",
            "location": "Room 4B",
            "is_deadline": False,
            "attendees": ["mentor@northstarlabs.io"],
        },
        {
            "id": "evt-003",
            "title": "Deadline: Submit Q1 API Contract",
            "start_iso": _today_iso(15, 0),
            "end_iso": _today_iso(15, 30),
            "calendar_name": "Deadlines",
            "location": None,
            "is_deadline": True,
            "attendees": [],
        },
        {
            "id": "evt-004",
            "title": "Design Critique & Launch Readiness",
            "start_iso": _today_iso(16, 0),
            "end_iso": _today_iso(17, 0),
            "calendar_name": "Work",
            "location": "Studio B",
            "is_deadline": False,
            "attendees": ["team@acme-eng.com"],
        },
    ]


def fixture_watched_sources() -> list[dict]:
    return [
        {
            "id": "src-rss-hn",
            "name": "Engineering Blogs Digest",
            "kind": "rss",
            "url": "https://simonwillison.net/atom/everything/",
            "priority_weight": 85,
            "enabled": True,
        },
        {
            "id": "src-gh-fastapi",
            "name": "FastAPI Releases",
            "kind": "github",
            "url": "https://github.com/fastapi/fastapi/releases.atom",
            "priority_weight": 80,
            "enabled": True,
        },
        {
            "id": "src-jobs-ml",
            "name": "AI Engineering Internships",
            "kind": "jobs",
            "url": "https://boards.greenhouse.io/embed/job_board?for=anthropic",
            "priority_weight": 95,
            "enabled": True,
        },
        {
            "id": "src-web-docs",
            "name": "Gemini API Changelog",
            "kind": "web_diff",
            "url": "https://ai.google.dev/gemini-api/docs/changelog",
            "priority_weight": 90,
            "enabled": True,
        },
    ]


def fixture_watcher_items() -> list[dict]:
    now_iso = datetime.now(timezone.utc).isoformat()
    return [
        {
            "source_id": "src-gh-fastapi",
            "title": "FastAPI 0.118.x released with improved OpenAPI 3.1 validation",
            "summary": "Includes tighter Pydantic schema generation for nested Union types and faster dependency graph caching.",
            "citation_label": "FastAPI Releases · GitHub",
            "citation_url": "https://github.com/fastapi/fastapi/releases",
            "relevance_score": 88,
            "published_at": now_iso,
        },
        {
            "source_id": "src-jobs-ml",
            "title": "New Applied AI Engineer Internship cohort opened (Summer 2027)",
            "summary": "Focus areas include tool-use evaluation harnesses, latency optimization, and human-in-the-loop safety gates.",
            "citation_label": "Engineering Careers Board",
            "citation_url": "https://boards.greenhouse.io/",
            "relevance_score": 96,
            "published_at": now_iso,
        },
        {
            "source_id": "src-web-docs",
            "title": "Changelog diff: structured JSON output stability note added",
            "summary": "Updated guidance recommends strict lowercase JSON Schema types and stateless single-turn synthesis.",
            "citation_label": "Gemini API Changelog",
            "citation_url": "https://ai.google.dev/gemini-api/docs/changelog",
            "relevance_score": 91,
            "published_at": now_iso,
        },
    ]


def default_preferences() -> dict:
    return {
        "vip_senders": ["elena.vance@acme-eng.com", "mchen@northstarlabs.io"],
        "quiet_hours_start": "21:00",
        "quiet_hours_end": "08:00",
        "timezone": "America/Los_Angeles",
        "tone_rules": "Concise, direct, warm professional tone. Prefer bullet points for decisions and never commit to dates without checking focus blocks.",
        "topic_weights": {
            "engineering": 95,
            "internships": 90,
            "architecture": 85,
            "newsletters": 35,
            "promotions": 5,
        },
    }
