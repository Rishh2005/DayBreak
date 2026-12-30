"""Immutable append-only audit log and idempotency ledger."""

from __future__ import annotations

import json
import uuid
from typing import Any

from app.db import db_session, utc_now_iso


def get_idempotent_result(db_path: str, idempotency_key: str) -> dict[str, Any] | None:
    """Return previously stored result for an idempotency key, if present."""
    with db_session(db_path) as conn:
        row = conn.execute(
            "SELECT result_json FROM idempotency_keys WHERE idempotency_key = ?",
            (idempotency_key,),
        ).fetchone()
        if not row:
            return None
        return json.loads(row["result_json"])


def record_idempotent_result(
    db_path: str, idempotency_key: str, job_name: str, result: dict[str, Any]
) -> None:
    """Persist an idempotency result atomically (ignore duplicates)."""
    with db_session(db_path) as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO idempotency_keys (idempotency_key, job_name, result_json, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (idempotency_key, job_name, json.dumps(result), utc_now_iso()),
        )


def append_audit_log(
    db_path: str,
    *,
    actor: str,
    action_type: str,
    tier: str,
    status: str,
    target_id: str | None = None,
    idempotency_key: str | None = None,
    details: dict[str, Any] | None = None,
    undo_payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Append an immutable event to audit_logs."""
    entry_id = f"aud-{uuid.uuid4().hex[:12]}"
    created_at = utc_now_iso()
    details_safe = details or {}
    with db_session(db_path) as conn:
        conn.execute(
            """
            INSERT INTO audit_logs (
                id, actor, action_type, tier, target_id, status,
                idempotency_key, details_json, undo_payload_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                entry_id,
                actor,
                action_type,
                tier,
                target_id,
                status,
                idempotency_key,
                json.dumps(details_safe),
                json.dumps(undo_payload) if undo_payload is not None else None,
                created_at,
            ),
        )
    return {
        "id": entry_id,
        "actor": actor,
        "action_type": action_type,
        "tier": tier,
        "target_id": target_id,
        "status": status,
        "idempotency_key": idempotency_key,
        "details": details_safe,
        "undo_available": undo_payload is not None,
        "created_at": created_at,
    }


def list_audit_logs(db_path: str, limit: int = 100) -> list[dict[str, Any]]:
    safe_limit = max(1, min(int(limit), 500))
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, actor, action_type, tier, target_id, status,
                   idempotency_key, details_json, undo_payload_json, created_at
            FROM audit_logs
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (safe_limit,),
        ).fetchall()
    return [
        {
            "id": row["id"],
            "actor": row["actor"],
            "action_type": row["action_type"],
            "tier": row["tier"],
            "target_id": row["target_id"],
            "status": row["status"],
            "idempotency_key": row["idempotency_key"],
            "details": json.loads(row["details_json"] or "{}"),
            "undo_payload": json.loads(row["undo_payload_json"])
            if row["undo_payload_json"]
            else None,
            "undo_available": row["undo_payload_json"] is not None,
            "created_at": row["created_at"],
        }
        for row in rows
    ]
