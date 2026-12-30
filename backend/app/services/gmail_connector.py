"""Gmail connector supporting per-request Bearer OAuth tokens and Dry-Run fixtures."""

from __future__ import annotations

import json
import re
from typing import Any

from app.db import db_session, utc_now_iso
from app.fixtures import fixture_gmail_threads
from app.services.triage_classifier import classify_thread_record

GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"


def _parse_sender(raw_from: str) -> tuple[str, str]:
    match = re.match(r'^(?:"?([^"]*?)"?\s*)?<([^<>@\s]+@[^<>@\s]+)>$', raw_from.strip())
    if match:
        email = match.group(2).strip()
        name = (match.group(1) or "").strip() or email.split("@")[0]
        return name, email
    return raw_from.strip() or "Unknown", raw_from.strip()


def fetch_recent_threads(
    *,
    access_token: str | None,
    user_email: str,
    lookback_days: int = 14,
    dry_run: bool = True,
) -> list[dict[str, Any]]:
    """Fetch recent Gmail threads via Bearer token, or return fixture data in Dry-Run mode."""
    if dry_run or not access_token:
        return fixture_gmail_threads()

    query = f"(in:inbox OR in:sent) newer_than:{int(lookback_days)}d -in:trash -in:spam -in:drafts"
    headers = {"Authorization": f"Bearer {access_token}"}
    records: list[dict[str, Any]] = []

    import httpx

    with httpx.Client(timeout=15.0) as client:
        list_resp = client.get(
            f"{GMAIL_BASE}/threads",
            params={"maxResults": 35, "q": query},
            headers=headers,
        )
        list_resp.raise_for_status()
        refs = list_resp.json().get("threads", [])

        for ref in refs:
            thread_id = ref.get("id")
            if not thread_id:
                continue
            detail_resp = client.get(
                f"{GMAIL_BASE}/threads/{thread_id}",
                params={"format": "metadata"},
                headers=headers,
            )
            if detail_resp.status_code != 200:
                continue
            messages = detail_resp.json().get("messages", [])
            if not messages:
                continue
            latest = messages[-1]
            hdr_map = {
                h.get("name", ""): h.get("value", "")
                for h in (latest.get("payload", {}).get("headers") or [])
            }
            sender_name, sender_email = _parse_sender(hdr_map.get("From", ""))
            labels = latest.get("labelIds") or []
            is_from_me = bool(
                user_email and sender_email.lower() == user_email.strip().lower()
            )
            records.append(
                {
                    "id": thread_id,
                    "subject": hdr_map.get("Subject") or "(No subject)",
                    "sender_name": sender_name,
                    "sender_email": sender_email,
                    "snippet": latest.get("snippet", ""),
                    "headers": hdr_map,
                    "labels": labels,
                    "is_from_me": is_from_me,
                    "is_unread": "UNREAD" in labels,
                    "is_in_inbox": any("INBOX" in (m.get("labelIds") or []) for m in messages),
                    "last_activity_ms": int(latest.get("internalDate") or 0),
                }
            )
    return records


def sync_threads_to_db(
    db_path: str,
    raw_threads: list[dict[str, Any]],
    *,
    vip_senders: list[str],
    preserve_manual_overrides: bool = True,
) -> list[dict[str, Any]]:
    """Classify and upsert Gmail threads idempotently into SQLite."""
    now = utc_now_iso()
    classified: list[dict[str, Any]] = []

    with db_session(db_path) as conn:
        existing_rows = {
            row["id"]: row
            for row in conn.execute(
                "SELECT id, bucket, auto_bucket FROM triaged_threads"
            ).fetchall()
        }

        for raw in raw_threads:
            item = classify_thread_record(raw, vip_senders=vip_senders)
            prev = existing_rows.get(item["id"])
            if preserve_manual_overrides and prev and prev["bucket"] != prev["auto_bucket"]:
                item["bucket"] = prev["bucket"]

            conn.execute(
                """
                INSERT INTO triaged_threads (
                    id, subject, sender_name, sender_email, snippet,
                    bucket, auto_bucket, triage_reason, priority_score,
                    quarantine_score, quarantine_category, quarantine_signals_json,
                    unsubscribe_url, is_unread, is_in_inbox, last_activity_ms, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    subject=excluded.subject,
                    sender_name=excluded.sender_name,
                    sender_email=excluded.sender_email,
                    snippet=excluded.snippet,
                    bucket=excluded.bucket,
                    auto_bucket=excluded.auto_bucket,
                    triage_reason=excluded.triage_reason,
                    priority_score=excluded.priority_score,
                    quarantine_score=excluded.quarantine_score,
                    quarantine_category=excluded.quarantine_category,
                    quarantine_signals_json=excluded.quarantine_signals_json,
                    unsubscribe_url=excluded.unsubscribe_url,
                    is_unread=excluded.is_unread,
                    is_in_inbox=excluded.is_in_inbox,
                    last_activity_ms=excluded.last_activity_ms,
                    updated_at=excluded.updated_at
                """,
                (
                    item["id"],
                    item["subject"],
                    item["sender_name"],
                    item["sender_email"],
                    item["snippet"],
                    item["bucket"],
                    item["auto_bucket"],
                    item["triage_reason"],
                    item["priority_score"],
                    item["quarantine_score"],
                    item["quarantine_category"],
                    json.dumps(item["quarantine_signals"]),
                    item["unsubscribe_url"],
                    1 if item["is_unread"] else 0,
                    1 if item["is_in_inbox"] else 0,
                    item["last_activity_ms"],
                    now,
                ),
            )
            classified.append(item)

        conn.execute(
            """
            INSERT INTO ingestion_cursors (source, cursor_value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(source) DO UPDATE SET
                cursor_value=excluded.cursor_value,
                updated_at=excluded.updated_at
            """,
            ("gmail", now, now),
        )

    return classified


def list_stored_threads(db_path: str, bucket: str | None = None, search: str | None = None) -> list[dict[str, Any]]:
    query = (
        "SELECT id, subject, sender_name, sender_email, snippet, bucket, auto_bucket, "
        "triage_reason, priority_score, quarantine_score, quarantine_category, "
        "quarantine_signals_json, unsubscribe_url, is_unread, is_in_inbox, last_activity_ms "
        "FROM triaged_threads"
    )
    clauses: list[str] = []
    params: list[Any] = []
    if bucket and bucket != "all":
        clauses.append("bucket = ?")
        params.append(bucket)
    if search and search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(subject LIKE ? OR sender_name LIKE ? OR sender_email LIKE ? OR snippet LIKE ?)")
        params.extend([like, like, like, like])
    if clauses:
        query += " WHERE " + " AND ".join(clauses)
    query += " ORDER BY priority_score DESC, last_activity_ms DESC"

    with db_session(db_path) as conn:
        rows = conn.execute(query, params).fetchall()

    return [
        {
            "id": r["id"],
            "subject": r["subject"],
            "sender_name": r["sender_name"],
            "sender_email": r["sender_email"],
            "snippet": r["snippet"],
            "bucket": r["bucket"],
            "auto_bucket": r["auto_bucket"],
            "triage_reason": r["triage_reason"],
            "priority_score": r["priority_score"],
            "quarantine_score": r["quarantine_score"],
            "quarantine_category": r["quarantine_category"],
            "quarantine_signals": json.loads(r["quarantine_signals_json"] or "[]"),
            "unsubscribe_url": r["unsubscribe_url"],
            "is_unread": bool(r["is_unread"]),
            "is_in_inbox": bool(r["is_in_inbox"]),
            "last_activity_ms": r["last_activity_ms"],
        }
        for r in rows
    ]
