"""Pydantic request/response models for Daybreak Agent API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

TriageBucket = Literal["action_needed", "waiting_on_reply", "fyi_newsletter", "quarantine"]
PermissionTier = Literal["read_digest", "draft_stage", "mutate_send_delete"]
ActionType = Literal[
    "draft_reply",
    "propose_meeting_slots",
    "create_calendar_hold",
    "snooze_thread",
    "quarantine_batch",
    "create_task",
]
SourceKind = Literal["rss", "github", "jobs", "web_diff"]


class ThreadRecord(BaseModel):
    id: str
    subject: str
    sender_name: str
    sender_email: str
    snippet: str
    bucket: TriageBucket
    auto_bucket: TriageBucket
    triage_reason: str
    priority_score: int = 50
    quarantine_score: int = 0
    quarantine_category: str | None = None
    quarantine_signals: list[str] = Field(default_factory=list)
    unsubscribe_url: str | None = None
    is_unread: bool = True
    is_in_inbox: bool = True
    last_activity_ms: int


class TriageReassignRequest(BaseModel):
    bucket: TriageBucket


class QuarantineBatchRequest(BaseModel):
    thread_ids: list[str] = Field(min_length=1)
    action: Literal["archive", "trash"]
    confirmed: bool = False
    dry_run: bool = True
    idempotency_key: str | None = None


class CreateTaskRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    due_date: str
    priority: Literal["high", "medium", "low"] = "medium"
    estimated_minutes: int = Field(default=30, ge=5, le=480)
    source_thread_id: str | None = None


class UpdateTaskRequest(BaseModel):
    status: Literal["open", "done", "rolled_over"]


class WatchedSourceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    kind: SourceKind
    url: str = Field(min_length=8, max_length=500)
    priority_weight: int = Field(default=60, ge=1, le=100)
    enabled: bool = True


class DigestRunRequest(BaseModel):
    period: Literal["morning", "evening"] = "morning"
    dry_run: bool = True
    idempotency_key: str | None = None


class ActionProposalCreate(BaseModel):
    action_type: ActionType
    title: str = Field(min_length=2, max_length=160)
    rationale: str = Field(min_length=2, max_length=500)
    payload: dict[str, Any] = Field(default_factory=dict)
    source_id: str | None = None


class ExecuteProposalRequest(BaseModel):
    confirmed: bool = False
    dry_run: bool = True
    idempotency_key: str | None = None


class PreferencesUpdate(BaseModel):
    vip_senders: list[str] | None = None
    quiet_hours_start: str | None = None
    quiet_hours_end: str | None = None
    timezone: str | None = None
    tone_rules: str | None = None
    topic_weights: dict[str, int] | None = None


class BriefingRequest(BaseModel):
    dry_run: bool = True
    idempotency_key: str | None = None
    date_iso: str | None = None
