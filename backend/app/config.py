"""Environment configuration for Daybreak Agent backend."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

BASE_DIR = Path(__file__).resolve().parent.parent


def _parse_origins(raw: str) -> list[str]:
    origins = [item.strip() for item in raw.split(",") if item.strip()]
    return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]


@dataclass(frozen=True)
class Settings:
    """Strongly typed runtime settings loaded exclusively from env vars."""

    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    gemini_model: str = field(default_factory=lambda: os.getenv("DAYBREAK_GEMINI_MODEL", "gemini-helium"))
    database_path: str = field(
        default_factory=lambda: os.getenv("DAYBREAK_DB_PATH", str(BASE_DIR / "data" / "daybreak.db"))
    )
    allowed_origins: list[str] = field(
        default_factory=lambda: _parse_origins(
            os.getenv("DAYBREAK_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
        )
    )
    default_timezone: str = field(default_factory=lambda: os.getenv("DAYBREAK_TIMEZONE", "America/Los_Angeles"))
    dry_run_default: bool = field(
        default_factory=lambda: os.getenv("DAYBREAK_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
    )
    morning_digest_hour: int = field(default_factory=lambda: int(os.getenv("DAYBREAK_MORNING_HOUR", "7")))
    evening_digest_hour: int = field(default_factory=lambda: int(os.getenv("DAYBREAK_EVENING_HOUR", "18")))
    worker_poll_minutes: int = field(default_factory=lambda: int(os.getenv("DAYBREAK_WATCHER_INTERVAL_MIN", "30")))
    max_retries: int = field(default_factory=lambda: int(os.getenv("DAYBREAK_MAX_RETRIES", "3")))


def get_settings() -> Settings:
    return Settings()
