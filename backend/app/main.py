"""FastAPI entrypoint for Daybreak Agent backend."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.db import db_session, run_migrations, utc_now_iso
from app.fixtures import default_preferences
from app.models import (
    ActionProposalCreate,
    BriefingRequest,
    CreateTaskRequest,
    DigestRunRequest,
    ExecuteProposalRequest,
    PreferencesUpdate,
    QuarantineBatchRequest,
    TriageReassignRequest,
    UpdateTaskRequest,
    WatchedSourceCreate,
)
from app.services.action_executor import (
    ConfirmationRequiredError,
    create_proposal,
    execute_proposal,
    list_proposals,
)
from app.services.audit_store import append_audit_log, list_audit_logs
from app.services.calendar_sync import fetch_calendar_events, sync_events_to_db
from app.services.gemini_service import synthesize_briefing_narrative
from app.services.gmail_connector import (
    fetch_recent_threads,
    list_stored_threads,
    sync_threads_to_db,
)
from app.services.planner_engine import (
    build_daily_plan,
    create_task,
    rollover_unfinished_tasks,
)
from app.services.watchers_digest import (
    add_watched_source,
    list_watched_sources,
    run_watcher_digest,
    seed_default_sources,
)


def _load_preferences(db_path: str) -> dict[str, Any]:
    prefs = default_preferences()
    with db_session(db_path) as conn:
        rows = conn.execute("SELECT pref_key, value_json FROM user_preferences").fetchall()
    for row in rows:
        prefs[row["pref_key"]] = json.loads(row["value_json"])
    return prefs


def _save_preferences(db_path: str, patch: dict[str, Any]) -> dict[str, Any]:
    now = utc_now_iso()
    with db_session(db_path) as conn:
        for key, value in patch.items():
            if value is None:
                continue
            conn.execute(
                """
                INSERT INTO user_preferences (pref_key, value_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(pref_key) DO UPDATE SET
                    value_json=excluded.value_json,
                    updated_at=excluded.updated_at
                """,
                (key, json.dumps(value), now),
            )
    return _load_preferences(db_path)


def _bootstrap_db(settings: Settings) -> None:
    run_migrations(settings.database_path)
    seed_default_sources(settings.database_path)


def _extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip() or None
    return None


def create_app(settings_override: Settings | None = None) -> FastAPI:
    app_settings = settings_override or get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        _bootstrap_db(app_settings)
        yield

    app = FastAPI(
        title="Daybreak Agent API",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-User-Email"],
    )

    def settings_dep() -> Settings:
        return app_settings

    @app.get("/api/v1/health")
    def health(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "daybreak-agent",
            "dry_run_default": cfg.dry_run_default,
            "timezone": cfg.default_timezone,
            "gemini_configured": bool(cfg.gemini_api_key),
        }

    @app.post("/api/v1/briefing/morning")
    def generate_morning_briefing(
        body: BriefingRequest,
        authorization: str | None = Header(default=None),
        x_user_email: str = Header(default=""),
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        token = _extract_bearer(authorization)
        prefs = _load_preferences(cfg.database_path)
        raw_threads = fetch_recent_threads(
            access_token=token,
            user_email=x_user_email,
            dry_run=body.dry_run,
        )
        threads = sync_threads_to_db(
            cfg.database_path,
            raw_threads,
            vip_senders=prefs.get("vip_senders", []),
        )
        events = fetch_calendar_events(access_token=token, dry_run=body.dry_run)
        sync_events_to_db(cfg.database_path, events)

        digest = run_watcher_digest(
            cfg.database_path,
            period="morning",
            dry_run=body.dry_run,
            idempotency_key=body.idempotency_key,
        )
        plan = build_daily_plan(cfg.database_path)

        counts = {
            "action_needed": sum(1 for t in threads if t["bucket"] == "action_needed"),
            "waiting_on_reply": sum(1 for t in threads if t["bucket"] == "waiting_on_reply"),
            "fyi_newsletter": sum(1 for t in threads if t["bucket"] == "fyi_newsletter"),
            "quarantine": sum(1 for t in threads if t["bucket"] == "quarantine"),
        }

        narrative = synthesize_briefing_narrative(
            cfg,
            action_count=counts["action_needed"],
            waiting_count=counts["waiting_on_reply"],
            quarantine_count=counts["quarantine"],
            conflict_count=len(plan["conflicts"]),
            top_priorities=[p["title"] for p in plan["top_priorities"]],
            watcher_highlights=[h["title"] for h in digest["highlights"][:3]],
            tone_rules=prefs.get("tone_rules", ""),
        )

        append_audit_log(
            cfg.database_path,
            actor="daybreak_agent",
            action_type="morning_briefing_generated",
            tier="read_digest",
            status="simulated" if body.dry_run else "completed",
            idempotency_key=body.idempotency_key,
            details={"counts": counts, "conflicts": len(plan["conflicts"])},
        )

        return {
            "generated_at": utc_now_iso(),
            "dry_run": body.dry_run,
            "narrative": narrative,
            "counts": counts,
            "plan": plan,
            "digest": digest,
        }

    @app.get("/api/v1/threads")
    def get_threads(
        bucket: str | None = Query(default=None),
        search: str | None = Query(default=None),
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        return {"threads": list_stored_threads(cfg.database_path, bucket=bucket, search=search)}

    @app.patch("/api/v1/threads/{thread_id}/bucket")
    def reassign_thread_bucket(
        thread_id: str,
        body: TriageReassignRequest,
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        with db_session(cfg.database_path) as conn:
            row = conn.execute(
                "SELECT id, bucket FROM triaged_threads WHERE id = ?",
                (thread_id,),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Thread not found")
            prev_bucket = row["bucket"]
            conn.execute(
                "UPDATE triaged_threads SET bucket = ?, triage_reason = 'Moved manually', updated_at = ? WHERE id = ?",
                (body.bucket, utc_now_iso(), thread_id),
            )
        append_audit_log(
            cfg.database_path,
            actor="user",
            action_type="thread_reassigned",
            tier="draft_stage",
            target_id=thread_id,
            status="completed",
            details={"from_bucket": prev_bucket, "to_bucket": body.bucket},
            undo_payload={"kind": "restore_bucket", "thread_id": thread_id, "bucket": prev_bucket},
        )
        return {"id": thread_id, "bucket": body.bucket}

    @app.post("/api/v1/quarantine/batch")
    def quarantine_batch(
        body: QuarantineBatchRequest,
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        if not body.confirmed:
            append_audit_log(
                cfg.database_path,
                actor="user",
                action_type=f"quarantine_{body.action}",
                tier="mutate_send_delete",
                status="blocked",
                idempotency_key=body.idempotency_key,
                details={"thread_ids": body.thread_ids, "reason": "confirmation_missing"},
            )
            raise HTTPException(
                status_code=403,
                detail="Explicit user confirmation is required before archiving or trashing quarantined threads.",
            )

        now = utc_now_iso()
        with db_session(cfg.database_path) as conn:
            for tid in body.thread_ids:
                conn.execute(
                    "UPDATE triaged_threads SET is_in_inbox = 0, bucket = 'quarantine', updated_at = ? WHERE id = ?",
                    (now, tid),
                )

        audit = append_audit_log(
            cfg.database_path,
            actor="user_confirmed",
            action_type=f"quarantine_{body.action}",
            tier="mutate_send_delete",
            status="simulated" if body.dry_run else "completed",
            idempotency_key=body.idempotency_key,
            details={"count": len(body.thread_ids), "thread_ids": body.thread_ids},
            undo_payload={"kind": "restore_threads", "thread_ids": body.thread_ids},
        )
        return {"status": "ok", "count": len(body.thread_ids), "audit_id": audit["id"]}

    @app.get("/api/v1/timeline")
    def get_timeline(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        return build_daily_plan(cfg.database_path)

    @app.post("/api/v1/tasks")
    def add_task(body: CreateTaskRequest, cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        task = create_task(
            cfg.database_path,
            title=body.title,
            due_date=body.due_date,
            priority=body.priority,
            estimated_minutes=body.estimated_minutes,
            source_thread_id=body.source_thread_id,
        )
        append_audit_log(
            cfg.database_path,
            actor="user",
            action_type="create_task",
            tier="draft_stage",
            target_id=task["id"],
            status="completed",
            details={"title": task["title"], "due_date": task["due_date"]},
        )
        return task

    @app.patch("/api/v1/tasks/{task_id}")
    def update_task_status(
        task_id: str,
        body: UpdateTaskRequest,
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        with db_session(cfg.database_path) as conn:
            cur = conn.execute(
                "UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?",
                (body.status, utc_now_iso(), task_id),
            )
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Task not found")
        return {"id": task_id, "status": body.status}

    @app.post("/api/v1/tasks/rollover")
    def trigger_rollover(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        summary = rollover_unfinished_tasks(cfg.database_path)
        append_audit_log(
            cfg.database_path,
            actor="user",
            action_type="eod_task_rollover",
            tier="draft_stage",
            status="completed",
            details=summary,
        )
        return summary

    @app.get("/api/v1/watchers")
    def get_watchers(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        return {"sources": list_watched_sources(cfg.database_path)}

    @app.post("/api/v1/watchers")
    def create_watcher(
        body: WatchedSourceCreate,
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        try:
            source = add_watched_source(
                cfg.database_path,
                name=body.name,
                kind=body.kind,
                url=body.url,
                priority_weight=body.priority_weight,
                enabled=body.enabled,
            )
            return source
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/api/v1/watchers/{source_id}")
    def delete_watcher(source_id: str, cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        with db_session(cfg.database_path) as conn:
            cur = conn.execute("DELETE FROM watched_sources WHERE id = ?", (source_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Watched source not found")
        return {"deleted": source_id}

    @app.post("/api/v1/digests/run")
    def run_digest(body: DigestRunRequest, cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        return run_watcher_digest(
            cfg.database_path,
            period=body.period,
            dry_run=body.dry_run,
            idempotency_key=body.idempotency_key,
        )

    @app.get("/api/v1/actions")
    def get_actions(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        return {"proposals": list_proposals(cfg.database_path)}

    @app.post("/api/v1/actions")
    def stage_action(
        body: ActionProposalCreate,
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        return create_proposal(
            cfg.database_path,
            action_type=body.action_type,
            title=body.title,
            rationale=body.rationale,
            payload=body.payload,
            source_id=body.source_id,
        )

    @app.post("/api/v1/actions/{proposal_id}/execute")
    def run_action(
        proposal_id: str,
        body: ExecuteProposalRequest,
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        try:
            return execute_proposal(
                cfg.database_path,
                proposal_id,
                confirmed=body.confirmed,
                dry_run=body.dry_run,
                idempotency_key=body.idempotency_key,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ConfirmationRequiredError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.get("/api/v1/memory")
    def get_memory(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        with db_session(cfg.database_path) as conn:
            ephemeral = [
                dict(r)
                for r in conn.execute(
                    "SELECT thread_id, summary, expires_at, created_at FROM ephemeral_memory ORDER BY created_at DESC"
                ).fetchall()
            ]
        return {
            "preferences": _load_preferences(cfg.database_path),
            "ephemeral_summaries": ephemeral,
        }

    @app.patch("/api/v1/memory")
    def update_memory(body: PreferencesUpdate, cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        updated = _save_preferences(cfg.database_path, body.model_dump(exclude_none=True))
        append_audit_log(
            cfg.database_path,
            actor="user",
            action_type="preferences_updated",
            tier="draft_stage",
            status="completed",
            details={"keys": list(body.model_dump(exclude_none=True).keys())},
        )
        return {"preferences": updated}

    @app.post("/api/v1/memory/reset")
    def reset_memory(cfg: Settings = Depends(settings_dep)) -> dict[str, Any]:
        with db_session(cfg.database_path) as conn:
            conn.execute("DELETE FROM user_preferences")
            conn.execute("DELETE FROM ephemeral_memory")
        append_audit_log(
            cfg.database_path,
            actor="user",
            action_type="memory_reset",
            tier="mutate_send_delete",
            status="completed",
            details={"reset_defaults": True},
        )
        return {"preferences": default_preferences(), "ephemeral_summaries": []}

    @app.get("/api/v1/audit")
    def get_audit(
        limit: int = Query(default=100, ge=1, le=500),
        cfg: Settings = Depends(settings_dep),
    ) -> dict[str, Any]:
        return {"logs": list_audit_logs(cfg.database_path, limit=limit)}

    return app


app = create_app()
