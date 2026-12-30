-- Daybreak Agent Initial Schema (SQLite 3 / PostgreSQL-compatible ANSI types)
-- All writes use parameterized queries; audit_logs is append-only.

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ingestion_cursors (
    source TEXT PRIMARY KEY,
    cursor_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    idempotency_key TEXT PRIMARY KEY,
    job_name TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS triaged_threads (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    snippet TEXT NOT NULL,
    bucket TEXT NOT NULL CHECK (bucket IN ('action_needed', 'waiting_on_reply', 'fyi_newsletter', 'quarantine')),
    auto_bucket TEXT NOT NULL CHECK (auto_bucket IN ('action_needed', 'waiting_on_reply', 'fyi_newsletter', 'quarantine')),
    triage_reason TEXT NOT NULL,
    priority_score INTEGER NOT NULL DEFAULT 50,
    quarantine_score INTEGER NOT NULL DEFAULT 0,
    quarantine_category TEXT,
    quarantine_signals_json TEXT NOT NULL DEFAULT '[]',
    unsubscribe_url TEXT,
    is_unread INTEGER NOT NULL DEFAULT 1,
    is_in_inbox INTEGER NOT NULL DEFAULT 1,
    last_activity_ms INTEGER NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    start_iso TEXT NOT NULL,
    end_iso TEXT NOT NULL,
    calendar_name TEXT NOT NULL DEFAULT 'Primary',
    location TEXT,
    is_conflict INTEGER NOT NULL DEFAULT 0,
    is_deadline INTEGER NOT NULL DEFAULT 0,
    attendees_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    due_date TEXT NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('high', 'medium', 'low')),
    status TEXT NOT NULL CHECK (status IN ('open', 'done', 'rolled_over')),
    estimated_minutes INTEGER NOT NULL DEFAULT 30,
    source_thread_id TEXT,
    rolled_over_from TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watched_sources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('rss', 'github', 'jobs', 'web_diff')),
    url TEXT NOT NULL,
    priority_weight INTEGER NOT NULL DEFAULT 50,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_fetched_at TEXT,
    last_content_hash TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watcher_items (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    dedupe_hash TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    citation_label TEXT NOT NULL,
    citation_url TEXT NOT NULL,
    relevance_score INTEGER NOT NULL DEFAULT 50,
    published_at TEXT NOT NULL,
    digest_period TEXT NOT NULL CHECK (digest_period IN ('morning', 'evening')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (source_id) REFERENCES watched_sources(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS digests (
    id TEXT PRIMARY KEY,
    period TEXT NOT NULL CHECK (period IN ('morning', 'evening')),
    idempotency_key TEXT NOT NULL UNIQUE,
    summary_text TEXT NOT NULL,
    highlights_json TEXT NOT NULL DEFAULT '[]',
    generated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS action_proposals (
    id TEXT PRIMARY KEY,
    action_type TEXT NOT NULL CHECK (action_type IN (
        'draft_reply',
        'propose_meeting_slots',
        'create_calendar_hold',
        'snooze_thread',
        'quarantine_batch',
        'create_task'
    )),
    tier TEXT NOT NULL CHECK (tier IN ('read_digest', 'draft_stage', 'mutate_send_delete')),
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'executed')),
    title TEXT NOT NULL,
    rationale TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    source_id TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS user_preferences (
    pref_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ephemeral_memory (
    thread_id TEXT PRIMARY KEY,
    summary TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    action_type TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('read_digest', 'draft_stage', 'mutate_send_delete')),
    target_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('completed', 'simulated', 'blocked', 'undone', 'failed')),
    idempotency_key TEXT,
    details_json TEXT NOT NULL DEFAULT '{}',
    undo_payload_json TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_threads_bucket ON triaged_threads(bucket);
CREATE INDEX IF NOT EXISTS idx_watcher_items_source ON watcher_items(source_id);
CREATE INDEX IF NOT EXISTS idx_proposals_status ON action_proposals(status);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
