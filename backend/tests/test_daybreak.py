"""End-to-end unit and idempotency tests for Daybreak Agent backend."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.db import run_migrations
from app.fixtures import fixture_calendar_events, fixture_gmail_threads
from app.services.action_executor import (
    ConfirmationRequiredError,
    create_proposal,
    execute_proposal,
)
from app.services.audit_store import list_audit_logs
from app.services.gmail_connector import list_stored_threads, sync_threads_to_db
from app.services.noise_firewall import extract_safe_unsubscribe_url, score_thread_noise
from app.services.planner_engine import (
    compute_focus_blocks,
    create_task,
    detect_conflicts,
    rollover_unfinished_tasks,
)
from app.services.watchers_digest import (
    run_watcher_digest,
    seed_default_sources,
    validate_external_url,
)


@pytest.fixture()
def temp_db(tmp_path: Path) -> str:
    db_file = tmp_path / "test_daybreak.db"
    run_migrations(str(db_file))
    seed_default_sources(str(db_file))
    return str(db_file)


def test_migrations_are_idempotent(temp_db: str) -> None:
    # Applying migrations a second time must be a no-op.
    applied_again = run_migrations(temp_db)
    assert applied_again == []


def test_gmail_ingestion_is_idempotent_and_preserves_overrides(temp_db: str) -> None:
    raw = fixture_gmail_threads()
    vips = ["elena.vance@acme-eng.com"]

    first = sync_threads_to_db(temp_db, raw, vip_senders=vips)
    second = sync_threads_to_db(temp_db, raw, vip_senders=vips)

    stored = list_stored_threads(temp_db)
    assert len(stored) == len(raw) == len(first) == len(second)

    quarantine_items = [t for t in stored if t["bucket"] == "quarantine"]
    assert any("FLASH SALE" in t["subject"] for t in quarantine_items)
    assert any("outbound pipeline" in t["subject"] for t in quarantine_items)


def test_noise_firewall_protects_vips_and_blocks_unsafe_unsubscribe() -> None:
    vip_assessment = score_thread_noise(
        sender_email="elena.vance@acme-eng.com",
        subject="Flash sale check",
        snippet="Invoice and promo code test",
        headers={"List-Unsubscribe": "<https://example.com/unsub>"},
        labels=["CATEGORY_PROMOTIONS"],
        vip_senders=["elena.vance@acme-eng.com"],
    )
    assert vip_assessment.should_quarantine is False
    assert vip_assessment.score == 0

    assert extract_safe_unsubscribe_url({"List-Unsubscribe": "<javascript:alert(1)>"}) is None
    assert extract_safe_unsubscribe_url({"List-Unsubscribe": "<http://127.0.0.1/unsub>"}) is None
    assert (
        extract_safe_unsubscribe_url({"List-Unsubscribe": "<https://good.example/unsub>"})
        == "https://good.example/unsub"
    )


def test_watcher_url_validation_and_idempotent_digest(temp_db: str) -> None:
    with pytest.raises(ValueError):
        validate_external_url("http://169.254.169.254/latest/meta-data/")
    with pytest.raises(ValueError):
        validate_external_url("file:///etc/passwd")

    first = run_watcher_digest(temp_db, period="morning", dry_run=True, idempotency_key="morning-2026-12-30")
    second = run_watcher_digest(temp_db, period="morning", dry_run=True, idempotency_key="morning-2026-12-30")
    third = run_watcher_digest(temp_db, period="evening", dry_run=True, idempotency_key="evening-2026-12-30")

    assert first["new_items_count"] == 3
    assert first["deduplicated_run"] is False
    assert second["deduplicated_run"] is True
    # Different digest run still deduplicates already-ingested items by content hash.
    assert third["new_items_count"] == 0


def test_planner_conflicts_focus_blocks_and_rollover(temp_db: str) -> None:
    events = fixture_calendar_events()
    annotated, conflicts = detect_conflicts(events)
    assert len(conflicts) == 1
    assert sum(1 for e in annotated if e["is_conflict"]) == 2

    blocks = compute_focus_blocks(events, work_start_hour=8, work_end_hour=19, min_minutes=45)
    assert len(blocks) >= 2

    create_task(temp_db, title="Finish contract", due_date="2026-12-30", priority="high")
    summary = rollover_unfinished_tasks(temp_db, from_date="2026-12-30")
    assert summary["rolled_over_count"] == 1
    assert summary["to_date"] == "2026-12-31"


def test_action_executor_blocks_unconfirmed_mutations_and_logs_audit(temp_db: str) -> None:
    proposal = create_proposal(
        temp_db,
        action_type="create_calendar_hold",
        title="Deep Work Block: API Contract",
        rationale="Protects 90 minutes before the 3pm deadline.",
        payload={"title": "Deep Work Block: API Contract", "start_iso": "2026-12-30T12:00:00+00:00", "end_iso": "2026-12-30T13:30:00+00:00"},
    )

    with pytest.raises(ConfirmationRequiredError):
        execute_proposal(temp_db, proposal["id"], confirmed=False, dry_run=True)

    result = execute_proposal(temp_db, proposal["id"], confirmed=True, dry_run=True, idempotency_key="hold-1")
    duplicate = execute_proposal(temp_db, proposal["id"], confirmed=True, dry_run=True, idempotency_key="hold-1")

    assert result["status"] == "executed"
    assert duplicate["deduplicated_run"] is True

    logs = list_audit_logs(temp_db)
    statuses = [l["status"] for l in logs]
    assert "blocked" in statuses
    assert "simulated" in statuses
