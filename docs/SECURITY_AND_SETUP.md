# Daybreak Agent — Architecture, Security & Setup Guide

## 1. Directory Structure

```text
daybreak/
├── backend/
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── migrations/
│   │   └── 001_initial_schema.sql
│   ├── app/
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── fixtures.py
│   │   ├── main.py                # FastAPI routes (/api/v1/*)
│   │   ├── models.py              # Pydantic request/response schemas
│   │   ├── worker.py              # APScheduler worker (digests + EOD rollover)
│   │   └── services/
│   │       ├── action_executor.py # Tiered approvals + confirmation gates
│   │       ├── audit_store.py     # Immutable audit log + idempotency keys
│   │       ├── calendar_sync.py   # Google Calendar v3 sync + fixtures
│   │       ├── gemini_service.py  # Server-side Gemini structured JSON calls
│   │       ├── gmail_connector.py # Gmail REST connector + DB upsert
│   │       ├── noise_firewall.py  # Spam/promo/outreach scoring + safe unsub URLs
│   │       ├── planner_engine.py  # Timeline, conflicts, focus blocks, rollover
│   │       ├── triage_classifier.py
│   │       └── watchers_digest.py # RSS/GitHub/jobs/web diff + dedupe digest
│   └── tests/
│       └── test_daybreak.py       # pytest suite
├── src/
│   ├── components/
│   │   ├── AgentWorkspace.tsx     # Full Daybreak Agent multi-view workspace
│   │   ├── ConfirmMutationModal.tsx
│   │   ├── SignedOutLanding.tsx   # Official Google Sign-In + Simulation Mode
│   │   ├── ThreadDetailPane.tsx
│   │   ├── TriageDashboard.tsx    # Live Gmail triage pane
│   │   └── views/                 # Briefing, Noise Vault, Timeline, Watchers, Approvals, Memory, Audit
│   ├── lib/
│   │   ├── agentClient.ts         # FastAPI client + transparent Simulation fallback
│   │   ├── firebaseAuth.ts        # Firebase Auth (in-memory OAuth access token only)
│   │   └── gmailApi.ts            # Live Gmail API helpers
│   └── types/
│       ├── agent.ts
│       └── gmail.ts
├── docs/
│   └── SECURITY_AND_SETUP.md
├── .env.example
└── .gitignore
```

## 2. OAuth Scopes Checklist & Least Privilege

| Scope | Status | Purpose | Least-Privilege Rationale |
| --- | --- | --- | --- |
| `https://www.googleapis.com/auth/gmail.modify` | **Active (Provisioned)** | Read recent threads, toggle read/unread, archive (`removeLabelIds: ['INBOX']`), trash, and send confirmed replies | Narrower than `https://mail.google.com/`; cannot permanently delete mail bypassing Trash or alter mailbox sharing settings. |
| `https://www.googleapis.com/auth/calendar.readonly` | *Optional (Checklist)* | Sync Google Calendar events & deadlines into Timeline | Read-only avoids unintended calendar edits during initial setup. |
| `https://www.googleapis.com/auth/calendar.events` | *Optional (Checklist)* | Create user-confirmed calendar focus holds | Enable only after granting explicit write permission for focus holds. |

### Credential & Token Boundaries
- OAuth access tokens are cached **strictly in JavaScript memory** (`src/lib/firebaseAuth.ts`) and cleared on sign-out or session expiry. They are never persisted in `localStorage`, `sessionStorage`, or frontend bundles.
- `GEMINI_API_KEY` stays strictly server-side inside `backend/app/config.py` (never prefixed with `VITE_`).
- External watcher URLs are validated in `watchers_digest.py` to permit only `http://` / `https://` and reject loopback, private, and cloud-metadata addresses.
- `List-Unsubscribe` header URLs are sanitized to reject `javascript:`, `data:`, and loopback hosts.
- All SQLite queries use parameterized placeholders (`?`).
- CORS uses an explicit origin allowlist (`DAYBREAK_ALLOWED_ORIGINS`), never `*`.

## 3. Running Locally (FastAPI + Worker + Tests)

```bash
# 1. Install Python backend dependencies
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"

# 2. Run pytest verification suite
pytest -v

# 3. Start FastAPI server (defaults to Dry-Run Simulation Mode until configured)
uvicorn app.main:app --reload --port 8000

# 4. In a separate terminal, start the background scheduler/worker
python -m app.worker
```

## 4. End-to-End Verification Steps

1. **(a) Morning Briefing Generation**
   - Open Daybreak -> click **Open Dry-Run Simulation** (or sign in with Google for live Gmail).
   - In **Morning Briefing**, click **Generate Briefing** (`POST /api/v1/briefing/morning`).
   - Confirm Top 3 Priorities Today, conflict alert between overlapping events, free focus blocks, and briefing summary render immediately.
2. **(b) Spam Quarantine + Confirmation Gate**
   - Navigate to **Noise Vault** to inspect scored promos, cold outreach, and automated receipts (0–100 score with signals and safe `https://` unsubscribe link).
   - Click **Archive** or **Trash** and verify the explicit confirmation modal lists affected threads and blocks execution until **Confirm** is clicked.
   - Verify the backend returns `403` when `POST /api/v1/quarantine/batch` is called with `confirmed: false`, recording a `blocked` event in `audit_logs`.
3. **(c) Watcher Digest Run**
   - Open **Watched Sources**, add or toggle an RSS/GitHub/Jobs/Web Diff watcher, and click **Run Morning Digest** (`POST /api/v1/digests/run`).
   - Re-run with the same idempotency key and confirm `deduplicated_run: true` with zero duplicate items.
4. **(d) Approved Reply / Calendar Hold Logged in Audit History**
   - Open **Approval Queue**, review a `create_calendar_hold` or `draft_reply` proposal card (showing its permission tier).
   - Click **Review & Confirm**, approve in the confirmation modal, and open **Audit Log** to verify the immutable entry, actor, idempotency key, and **Undo** action where reversible.
