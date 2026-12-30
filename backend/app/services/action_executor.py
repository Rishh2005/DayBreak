"""Draft-first action engine enforcing strict permission tiers and confirmation gates."""

from __future__ import annotations

import json
import uuid
from typing import Any

from app.db import db_session, utc_now_iso
from app.services.audit_store import (
    append_audit_log,
    get_idempotent_result,
    record_idempotent_result,
)

ACTION_TIER_MAP: dict[str, str] = {
    "draft_reply": "draft_stage",
    "propose_meeting_slots": "draft_stage",
    "create_task": "draft_stage",
    "snooze_thread": "mutate_send_delete",
    "create_calendar_hold": "mutate_send_delete",
    "quarantine_batch": "mutate_send_delete",
}


class ConfirmationRequiredError(PermissionError):
    """Raised when a mutating action is attempted without explicit human confirmation."""


def create_proposal(
    db_path: str,
    *,
    action_type: str,
    title: str,
    rationale: str,
    payload: dict[str, Any],
    source_id: str | None = None,
) -> dict[str, Any]:
    tier = ACTION_TIER_MAP.get(action_type, "mutate_send_delete")
    proposal_id = f"act-{uuid.uuid4().hex[:10]}"
    now = utc_now_iso()
    with db_session(db_path) as conn:
        conn.execute(
            """
            INSERT INTO action_proposals (
                id, action_type, tier, status, title, rationale, payload_json, source_id, created_at
            ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?)
            """,
            (proposal_id, action_type, tier, title, rationale, json.dumps(payload), source_id, now),
        )
    append_audit_log(
        db_path,
        actor="daybreak_agent",
        action_type=f"propose_{action_type}",
        tier="draft_stage",
        target_id=proposal_id,
        status="completed",
        details={"title": title, "target_tier": tier},
    )
    return {
        "id": proposal_id,
        "action_type": action_type,
        "tier": tier,
        "status": "pending",
        "title": title,
        "rationale": rationale,
        "payload": payload,
        "source_id": source_id,
        "created_at": now,
    }


def list_proposals(db_path: str) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, action_type, tier, status, title, rationale,
                   payload_json, source_id, created_at, resolved_at
            FROM action_proposals
            ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC
            """
        ).fetchall()
    return [
        {
            "id": r["id"],
            "action_type": r["action_type"],
            "tier": r["tier"],
            "status": r["status"],
            "title": r["title"],
            "rationale": r["rationale"],
            "payload": json.loads(r["payload_json"] or "{}"),
            "source_id": r["source_id"],
            "created_at": r["created_at"],
            "resolved_at": r["resolved_at"],
        }
        for r in rows
    ]


def execute_proposal(
    db_path: str,
    proposal_id: str,
    *,
    confirmed: bool,
    dry_run: bool = True,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    """Execute a staged proposal strictly enforcing tier confirmation and idempotency."""
    key = idempotency_key or f"exec:{proposal_id}"
    cached = get_idempotent_result(db_path, key)
    if cached is not None:
        return {**cached, "deduplicated_run": True}

    with db_session(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM action_proposals WHERE id = ?",
            (proposal_id,),
        ).fetchone()
    if not row:
        raise LookupError(f"Action proposal {proposal_id} not found.")

    tier = row["tier"]
    action_type = row["action_type"]
    payload = json.loads(row["payload_json"] or "{}")

    if tier == "mutate_send_delete" and not confirmed:
        append_audit_log(
            db_path,
            actor="user",
            action_type=action_type,
            tier=tier,
            target_id=proposal_id,
            status="blocked",
            idempotency_key=key,
            details={"reason": "Explicit confirmation required before mutation"},
        )
        raise ConfirmationRequiredError(
            "Explicit user confirmation is required before executing mutating, send, or delete actions."
        )

    now = utc_now_iso()
    undo_payload: dict[str, Any] | None = None

    with db_session(db_path) as conn:
        if action_type == "create_calendar_hold":
            evt_id = f"hold-{uuid.uuid4().hex[:8]}"
            conn.execute(
                """
                INSERT INTO calendar_events (
                    id, title, start_iso, end_iso, calendar_name, location,
                    is_conflict, is_deadline, attendees_json, updated_at
                ) VALUES (?, ?, ?, ?, 'Focus Holds', NULL, 0, 0, '[]', ?)
                """,
                (
                    evt_id,
                    payload.get("title", row["title"]),
                    payload.get("start_iso", now),
                    payload.get("end_iso", now),
                    now,
                ),
            )
            undo_payload = {"kind": "delete_event", "event_id": evt_id}
        elif action_type == "quarantine_batch":
            thread_ids = payload.get("thread_ids", [])
            undo_payload = {"kind": "restore_threads", "thread_ids": thread_ids}
            for tid in thread_ids:
                conn.execute(
                    "UPDATE triaged_threads SET is_in_inbox = 0, bucket = 'quarantine', updated_at = ? WHERE id = ?",
                    (now, tid),
                )
        elif action_type == "create_task":
            tsk_id = f"tsk-{uuid.uuid4().hex[:8]}"
            conn.execute(
                """
                INSERT INTO tasks (
                    id, title, due_date, priority, status, estimated_minutes,
                    source_thread_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?)
                """,
                (
                    tsk_id,
                    payload.get("title", row["title"]),
                    payload.get("due_date", now[:10]),
                    payload.get("priority", "medium"),
                    int(payload.get("estimated_minutes", 30)),
                    row["source_id"],
                    now,
                    now,
                ),
            )
            undo_payload = {"kind": "delete_task", "task_id": tsk_id}

        conn.execute(
            "UPDATE action_proposals SET status = 'executed', resolved_at = ? WHERE id = ?",
            (now, proposal_id),
        )

    audit_entry = append_audit_log(
        db_path,
        actor="user_confirmed" if confirmed else "agent_auto",
        action_type=action_type,
        tier=tier,
        target_id=proposal_id,
        status="simulated" if dry_run else "completed",
        idempotency_key=key,
        details={"title": row["title"], "payload": payload, "dry_run": dry_run},
        undo_payload=undo_payload,
    )

    result = {
        "proposal_id": proposal_id,
        "action_type": action_type,
        "tier": tier,
        "status": "executed",
        "dry_run": dry_run,
        "audit_id": audit_entry["id"],
        "undo_available": undo_payload is not None,
        "deduplicated_run": False,
    }
    record_idempotent_result(db_path, key, f"execute_{action_type}", result)
    return result
