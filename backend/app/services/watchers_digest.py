"""Online sources & agentic watchers with URL validation, deduplication, and delta digests."""

from __future__ import annotations

import hashlib
import ipaddress
import json
import uuid
from typing import Any
from urllib.parse import urlparse

from app.db import db_session, utc_now_iso
from app.fixtures import fixture_watched_sources, fixture_watcher_items
from app.services.audit_store import (
    append_audit_log,
    get_idempotent_result,
    record_idempotent_result,
)


def validate_external_url(url: str) -> str:
    """Validate watcher URL scheme and block loopback/private/metadata addresses."""
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"https", "http"} or not parsed.netloc:
        raise ValueError("Watcher URL must use http:// or https:// with a valid host.")
    host = (parsed.hostname or "").lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254", "::1"}:
        raise ValueError("Private, loopback, and metadata host URLs are not allowed.")
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise ValueError("Private or reserved IP addresses are not allowed.")
    except ValueError as exc:
        if "not allowed" in str(exc):
            raise
    return url.strip()


def compute_dedupe_hash(source_id: str, title: str, url: str) -> str:
    raw = f"{source_id}|{title.strip().lower()}|{url.strip().lower()}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def seed_default_sources(db_path: str) -> None:
    now = utc_now_iso()
    with db_session(db_path) as conn:
        for src in fixture_watched_sources():
            conn.execute(
                """
                INSERT OR IGNORE INTO watched_sources (
                    id, name, kind, url, priority_weight, enabled, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    src["id"],
                    src["name"],
                    src["kind"],
                    src["url"],
                    src["priority_weight"],
                    1 if src["enabled"] else 0,
                    now,
                ),
            )


def list_watched_sources(db_path: str) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, name, kind, url, priority_weight, enabled, last_fetched_at, created_at
            FROM watched_sources
            ORDER BY priority_weight DESC, name ASC
            """
        ).fetchall()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "kind": r["kind"],
            "url": r["url"],
            "priority_weight": r["priority_weight"],
            "enabled": bool(r["enabled"]),
            "last_fetched_at": r["last_fetched_at"],
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def add_watched_source(
    db_path: str, *, name: str, kind: str, url: str, priority_weight: int, enabled: bool
) -> dict[str, Any]:
    safe_url = validate_external_url(url)
    source_id = f"src-{uuid.uuid4().hex[:8]}"
    created_at = utc_now_iso()
    with db_session(db_path) as conn:
        conn.execute(
            """
            INSERT INTO watched_sources (
                id, name, kind, url, priority_weight, enabled, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (source_id, name.strip(), kind, safe_url, int(priority_weight), 1 if enabled else 0, created_at),
        )
    return {
        "id": source_id,
        "name": name.strip(),
        "kind": kind,
        "url": safe_url,
        "priority_weight": int(priority_weight),
        "enabled": enabled,
        "last_fetched_at": None,
        "created_at": created_at,
    }


def _fetch_live_rss_items(source: dict[str, Any]) -> list[dict[str, Any]]:
    safe_url = validate_external_url(source["url"])
    try:
        import feedparser  # type: ignore
        import httpx

        with httpx.Client(timeout=10.0, follow_redirects=False) as client:
            resp = client.get(safe_url, headers={"User-Agent": "DaybreakAgent/1.0"})
            resp.raise_for_status()
            parsed = feedparser.parse(resp.text)
        items: list[dict[str, Any]] = []
        for entry in parsed.entries[:5]:
            title = getattr(entry, "title", "Untitled update")
            link = getattr(entry, "link", safe_url)
            summary = (getattr(entry, "summary", "") or "")[:240]
            items.append(
                {
                    "source_id": source["id"],
                    "title": title,
                    "summary": summary,
                    "citation_label": source["name"],
                    "citation_url": link,
                    "relevance_score": int(source["priority_weight"]),
                    "published_at": utc_now_iso(),
                }
            )
        return items
    except Exception:
        return []


def run_watcher_digest(
    db_path: str,
    *,
    period: str = "morning",
    dry_run: bool = True,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    """Ingest, deduplicate, rank watched sources, and generate a delta digest once per key."""
    key = idempotency_key or f"digest:{period}:{utc_now_iso()[:13]}"
    existing = get_idempotent_result(db_path, key)
    if existing is not None:
        return {**existing, "deduplicated_run": True}

    sources = [s for s in list_watched_sources(db_path) if s["enabled"]]
    candidates: list[dict[str, Any]] = []

    if dry_run:
        candidates = fixture_watcher_items()
    else:
        for src in sources:
            if src["kind"] in {"rss", "github"}:
                candidates.extend(_fetch_live_rss_items(src))

    inserted_items: list[dict[str, Any]] = []
    now = utc_now_iso()

    with db_session(db_path) as conn:
        for item in candidates:
            dedupe_hash = compute_dedupe_hash(
                item["source_id"], item["title"], item["citation_url"]
            )
            exists = conn.execute(
                "SELECT id FROM watcher_items WHERE dedupe_hash = ?",
                (dedupe_hash,),
            ).fetchone()
            if exists:
                continue
            item_id = f"wi-{uuid.uuid4().hex[:10]}"
            conn.execute(
                """
                INSERT INTO watcher_items (
                    id, source_id, dedupe_hash, title, summary,
                    citation_label, citation_url, relevance_score,
                    published_at, digest_period, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item_id,
                    item["source_id"],
                    dedupe_hash,
                    item["title"],
                    item["summary"],
                    item["citation_label"],
                    item["citation_url"],
                    int(item["relevance_score"]),
                    item["published_at"],
                    period,
                    now,
                ),
            )
            inserted_items.append({**item, "id": item_id, "dedupe_hash": dedupe_hash})

        for src in sources:
            conn.execute(
                "UPDATE watched_sources SET last_fetched_at = ? WHERE id = ?",
                (now, src["id"]),
            )

        ranked_rows = conn.execute(
            """
            SELECT id, source_id, title, summary, citation_label, citation_url,
                   relevance_score, published_at, digest_period
            FROM watcher_items
            ORDER BY relevance_score DESC, created_at DESC
            LIMIT 10
            """
        ).fetchall()

    highlights = [
        {
            "id": r["id"],
            "title": r["title"],
            "summary": r["summary"],
            "citation_label": r["citation_label"],
            "citation_url": r["citation_url"],
            "relevance_score": r["relevance_score"],
            "digest_period": r["digest_period"],
        }
        for r in ranked_rows
    ]

    summary_text = (
        f"{len(inserted_items)} new item(s) ingested across {len(sources)} enabled watcher(s). "
        f"Top signal: {highlights[0]['title'] if highlights else 'No new updates yet.'}"
    )

    digest_id = f"dig-{uuid.uuid4().hex[:10]}"
    with db_session(db_path) as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO digests (
                id, period, idempotency_key, summary_text, highlights_json, generated_at
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (digest_id, period, key, summary_text, json.dumps(highlights), now),
        )

    result = {
        "digest_id": digest_id,
        "period": period,
        "idempotency_key": key,
        "new_items_count": len(inserted_items),
        "summary_text": summary_text,
        "highlights": highlights,
        "generated_at": now,
        "deduplicated_run": False,
    }
    record_idempotent_result(db_path, key, "watcher_digest", result)
    append_audit_log(
        db_path,
        actor="agent_worker",
        action_type="watcher_digest_run",
        tier="read_digest",
        target_id=digest_id,
        status="simulated" if dry_run else "completed",
        idempotency_key=key,
        details={"period": period, "new_items": len(inserted_items)},
    )
    return result
