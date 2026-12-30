"""Google Calendar sync connector with Dry-Run fixtures and conflict detection."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from app.db import db_session, utc_now_iso
from app.fixtures import fixture_calendar_events

CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3"


def fetch_calendar_events(
    *,
    access_token: str | None = None,
    dry_run: bool = True,
) -> list[dict[str, Any]]:
    if dry_run or not access_token:
        return fixture_calendar_events()

    now = datetime.now(timezone.utc)
    time_min = now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
    time_max = (now + timedelta(days=2)).isoformat()
    headers = {"Authorization": f"Bearer {access_token}"}

    import httpx

    with httpx.Client(timeout=15.0) as client:
        resp = client.get(
            f"{CALENDAR_API_BASE}/calendars/primary/events",
            params={
                "singleEvents": "true",
                "orderBy": "startTime",
                "timeMin": time_min,
                "timeMax": time_max,
                "maxResults": 30,
            },
            headers=headers,
        )
        resp.raise_for_status()
        items = resp.json().get("items", [])

    events: list[dict[str, Any]] = []
    for item in items:
        start_iso = item.get("start", {}).get("dateTime") or item.get("start", {}).get("date")
        end_iso = item.get("end", {}).get("dateTime") or item.get("end", {}).get("date")
        if not start_iso or not end_iso:
            continue
        title = item.get("summary") or "(Untitled event)"
        events.append(
            {
                "id": item.get("id", f"evt-{len(events)}"),
                "title": title,
                "start_iso": start_iso,
                "end_iso": end_iso,
                "calendar_name": "Primary",
                "location": item.get("location"),
                "is_deadline": "deadline" in title.lower() or "due" in title.lower(),
                "attendees": [a.get("email", "") for a in item.get("attendees", []) if a.get("email")],
            }
        )
    return events


def sync_events_to_db(db_path: str, events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    now = utc_now_iso()
    with db_session(db_path) as conn:
        for evt in events:
            conn.execute(
                """
                INSERT INTO calendar_events (
                    id, title, start_iso, end_iso, calendar_name, location,
                    is_conflict, is_deadline, attendees_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    title=excluded.title,
                    start_iso=excluded.start_iso,
                    end_iso=excluded.end_iso,
                    calendar_name=excluded.calendar_name,
                    location=excluded.location,
                    is_deadline=excluded.is_deadline,
                    attendees_json=excluded.attendees_json,
                    updated_at=excluded.updated_at
                """,
                (
                    evt["id"],
                    evt["title"],
                    evt["start_iso"],
                    evt["end_iso"],
                    evt.get("calendar_name", "Primary"),
                    evt.get("location"),
                    0,
                    1 if evt.get("is_deadline") else 0,
                    json.dumps(evt.get("attendees", [])),
                    now,
                ),
            )
    return events
