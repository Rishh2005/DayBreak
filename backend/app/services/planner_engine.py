"""Unified daily timeline planner: conflict detection, free focus blocks, Top 3 priorities, rollover."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from app.db import db_session, utc_now_iso


def _parse_iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def detect_conflicts(events: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """Detect overlapping calendar intervals and mark conflicting events."""
    ordered = sorted(events, key=lambda e: _parse_iso(e["start_iso"]))
    conflicts: list[dict[str, str]] = []
    flagged_ids: set[str] = set()

    for i in range(len(ordered)):
        a_start = _parse_iso(ordered[i]["start_iso"])
        a_end = _parse_iso(ordered[i]["end_iso"])
        for j in range(i + 1, len(ordered)):
            b_start = _parse_iso(ordered[j]["start_iso"])
            b_end = _parse_iso(ordered[j]["end_iso"])
            if b_start < a_end and a_start < b_end:
                flagged_ids.add(ordered[i]["id"])
                flagged_ids.add(ordered[j]["id"])
                conflicts.append(
                    {
                        "event_a_id": ordered[i]["id"],
                        "event_a_title": ordered[i]["title"],
                        "event_b_id": ordered[j]["id"],
                        "event_b_title": ordered[j]["title"],
                    }
                )

    annotated = [{**e, "is_conflict": e["id"] in flagged_ids} for e in ordered]
    return annotated, conflicts


def compute_focus_blocks(
    events: list[dict[str, Any]],
    *,
    work_start_hour: int = 8,
    work_end_hour: int = 19,
    min_minutes: int = 45,
) -> list[dict[str, Any]]:
    """Compute open focus windows inside waking/working hours."""
    if not events:
        base = datetime.now(timezone.utc).replace(hour=work_start_hour, minute=0, second=0, microsecond=0)
        end = base.replace(hour=work_end_hour)
        return [
            {
                "start_iso": base.isoformat(),
                "end_iso": end.isoformat(),
                "duration_minutes": (work_end_hour - work_start_hour) * 60,
            }
        ]

    sample_day = _parse_iso(events[0]["start_iso"])
    day_start = sample_day.replace(hour=work_start_hour, minute=0, second=0, microsecond=0)
    day_end = sample_day.replace(hour=work_end_hour, minute=0, second=0, microsecond=0)

    intervals = sorted(
        [(_parse_iso(e["start_iso"]), _parse_iso(e["end_iso"])) for e in events],
        key=lambda p: p[0],
    )
    merged: list[tuple[datetime, datetime]] = []
    for start, end in intervals:
        if not merged or start > merged[-1][1]:
            merged.append((max(start, day_start), min(end, day_end)))
        else:
            prev_s, prev_e = merged[-1]
            merged[-1] = (prev_s, max(prev_e, min(end, day_end)))

    blocks: list[dict[str, Any]] = []
    cursor = day_start
    for busy_start, busy_end in merged:
        if busy_start > cursor:
            mins = int((busy_start - cursor).total_seconds() // 60)
            if mins >= min_minutes:
                blocks.append(
                    {
                        "start_iso": cursor.isoformat(),
                        "end_iso": busy_start.isoformat(),
                        "duration_minutes": mins,
                    }
                )
        cursor = max(cursor, busy_end)

    if day_end > cursor:
        mins = int((day_end - cursor).total_seconds() // 60)
        if mins >= min_minutes:
            blocks.append(
                {
                    "start_iso": cursor.isoformat(),
                    "end_iso": day_end.isoformat(),
                    "duration_minutes": mins,
                }
            )
    return blocks


def build_daily_plan(db_path: str) -> dict[str, Any]:
    """Assemble unified timeline, conflicts, focus blocks, and Top 3 Priorities Today."""
    with db_session(db_path) as conn:
        event_rows = conn.execute(
            "SELECT id, title, start_iso, end_iso, calendar_name, location, is_deadline FROM calendar_events ORDER BY start_iso ASC"
        ).fetchall()
        task_rows = conn.execute(
            "SELECT id, title, due_date, priority, status, estimated_minutes, source_thread_id, rolled_over_from FROM tasks ORDER BY status ASC, due_date ASC"
        ).fetchall()
        action_rows = conn.execute(
            """
            SELECT id, subject, sender_name, priority_score
            FROM triaged_threads
            WHERE bucket = 'action_needed'
            ORDER BY priority_score DESC, last_activity_ms DESC
            LIMIT 5
            """
        ).fetchall()

    events_raw = [dict(r) for r in event_rows]
    events, conflicts = detect_conflicts(events_raw)
    focus_blocks = compute_focus_blocks(events)
    tasks = [dict(r) for r in task_rows]
    action_threads = [dict(r) for r in action_rows]

    top_priorities: list[dict[str, str]] = []
    for t in action_threads[:2]:
        top_priorities.append(
            {"id": f"pri-{t['id']}", "title": t["subject"], "source": f"Email · {t['sender_name']}"}
        )
    for task in [tk for tk in tasks if tk["status"] == "open"][:2]:
        if len(top_priorities) >= 3:
            break
        top_priorities.append(
            {"id": f"pri-{task['id']}", "title": task["title"], "source": f"Task · {task['priority'].title()}"}
        )
    for evt in [e for e in events if e.get("is_deadline")]:
        if len(top_priorities) >= 3:
            break
        top_priorities.append(
            {"id": f"pri-{evt['id']}", "title": evt["title"], "source": "Calendar Deadline"}
        )

    return {
        "events": events,
        "conflicts": conflicts,
        "focus_blocks": focus_blocks,
        "tasks": tasks,
        "top_priorities": top_priorities[:3],
    }


def create_task(
    db_path: str,
    *,
    title: str,
    due_date: str,
    priority: str = "medium",
    estimated_minutes: int = 30,
    source_thread_id: str | None = None,
) -> dict[str, Any]:
    task_id = f"tsk-{uuid.uuid4().hex[:8]}"
    now = utc_now_iso()
    with db_session(db_path) as conn:
        conn.execute(
            """
            INSERT INTO tasks (
                id, title, due_date, priority, status, estimated_minutes,
                source_thread_id, rolled_over_from, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'open', ?, ?, NULL, ?, ?)
            """,
            (task_id, title.strip(), due_date, priority, int(estimated_minutes), source_thread_id, now, now),
        )
    return {
        "id": task_id,
        "title": title.strip(),
        "due_date": due_date,
        "priority": priority,
        "status": "open",
        "estimated_minutes": int(estimated_minutes),
        "source_thread_id": source_thread_id,
        "rolled_over_from": None,
    }


def rollover_unfinished_tasks(db_path: str, *, from_date: str | None = None) -> dict[str, Any]:
    """End-of-day rollover advancing open past/today tasks to tomorrow."""
    today = from_date or datetime.now(timezone.utc).date().isoformat()
    tomorrow = (datetime.fromisoformat(today).date() + timedelta(days=1)).isoformat()
    now = utc_now_iso()

    with db_session(db_path) as conn:
        rows = conn.execute(
            "SELECT id, title, due_date FROM tasks WHERE status = 'open' AND due_date <= ?",
            (today,),
        ).fetchall()
        rolled_ids = [r["id"] for r in rows]
        for task_id in rolled_ids:
            conn.execute(
                """
                UPDATE tasks
                SET due_date = ?, status = 'rolled_over', rolled_over_from = ?, updated_at = ?
                WHERE id = ?
                """,
                (tomorrow, today, now, task_id),
            )
    return {
        "from_date": today,
        "to_date": tomorrow,
        "rolled_over_count": len(rolled_ids),
        "task_ids": rolled_ids,
    }
