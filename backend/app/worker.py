"""Background scheduler/worker with idempotency keys and exponential backoff retry."""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Callable, TypeVar

from app.config import get_settings
from app.db import run_migrations
from app.services.audit_store import append_audit_log
from app.services.planner_engine import rollover_unfinished_tasks
from app.services.watchers_digest import run_watcher_digest, seed_default_sources

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("daybreak.worker")

T = TypeVar("T")


def run_with_backoff(
    fn: Callable[[], T],
    *,
    max_retries: int = 3,
    base_delay_sec: float = 0.5,
) -> T:
    """Execute a background job with exponential backoff on transient failures."""
    last_exc: Exception | None = None
    for attempt in range(1, max_retries + 1):
        try:
            return fn()
        except Exception as exc:
            last_exc = exc
            if attempt == max_retries:
                break
            sleep_for = base_delay_sec * (2 ** (attempt - 1))
            logger.warning("Attempt %d/%d failed (%s); retrying in %.2fs", attempt, max_retries, exc, sleep_for)
            time.sleep(sleep_for)
    assert last_exc is not None
    raise last_exc


def run_scheduled_digest(period: str) -> None:
    settings = get_settings()
    day_key = datetime.now(timezone.utc).date().isoformat()
    idem_key = f"cron:{period}:{day_key}"
    result = run_with_backoff(
        lambda: run_watcher_digest(
            settings.database_path,
            period=period,
            dry_run=settings.dry_run_default,
            idempotency_key=idem_key,
        ),
        max_retries=settings.max_retries,
    )
    logger.info("Digest %s complete (deduplicated=%s)", idem_key, result.get("deduplicated_run"))


def run_eod_rollover() -> None:
    settings = get_settings()
    day_key = datetime.now(timezone.utc).date().isoformat()
    summary = run_with_backoff(
        lambda: rollover_unfinished_tasks(settings.database_path, from_date=day_key),
        max_retries=settings.max_retries,
    )
    append_audit_log(
        settings.database_path,
        actor="agent_worker",
        action_type="eod_task_rollover",
        tier="read_digest",
        status="completed",
        idempotency_key=f"rollover:{day_key}",
        details=summary,
    )
    logger.info("EOD rollover complete: %s", summary)


def start_worker() -> None:
    """Boot APScheduler blocking worker for digests, polling, and EOD rollover."""
    from apscheduler.schedulers.blocking import BlockingScheduler  # type: ignore

    settings = get_settings()
    run_migrations(settings.database_path)
    seed_default_sources(settings.database_path)

    scheduler = BlockingScheduler(timezone=settings.default_timezone)
    scheduler.add_job(
        lambda: run_scheduled_digest("morning"),
        trigger="cron",
        hour=settings.morning_digest_hour,
        minute=0,
        id="morning_digest",
        replace_existing=True,
    )
    scheduler.add_job(
        lambda: run_scheduled_digest("evening"),
        trigger="cron",
        hour=settings.evening_digest_hour,
        minute=0,
        id="evening_digest",
        replace_existing=True,
    )
    scheduler.add_job(
        run_eod_rollover,
        trigger="cron",
        hour=23,
        minute=55,
        id="eod_rollover",
        replace_existing=True,
    )

    logger.info("Daybreak worker started (tz=%s, dry_run=%s)", settings.default_timezone, settings.dry_run_default)
    scheduler.start()


if __name__ == "__main__":
    start_worker()
