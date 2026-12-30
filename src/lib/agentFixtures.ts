import type {
  AgentSnapshot,
  CalendarEventItem,
  FocusBlock,
  QuarantineItem,
} from '../types/agent';
import type { TriagedThread } from '../types/gmail';

function todayIsoAt(hour: number, minute = 0): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function hoursAgoMs(hours: number): number {
  return Date.now() - Math.round(hours * 60 * 60 * 1000);
}

export function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function computeConflictsAndFocus(events: CalendarEventItem[]): {
  annotated: CalendarEventItem[];
  conflicts: Array<{ a: string; b: string }>;
  focusBlocks: FocusBlock[];
} {
  const sorted = [...events].sort(
    (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
  );
  const flagged = new Set<string>();
  const conflicts: Array<{ a: string; b: string }> = [];

  for (let i = 0; i < sorted.length; i++) {
    const aStart = new Date(sorted[i].startIso).getTime();
    const aEnd = new Date(sorted[i].endIso).getTime();
    for (let j = i + 1; j < sorted.length; j++) {
      const bStart = new Date(sorted[j].startIso).getTime();
      const bEnd = new Date(sorted[j].endIso).getTime();
      if (bStart < aEnd && aStart < bEnd) {
        flagged.add(sorted[i].id);
        flagged.add(sorted[j].id);
        conflicts.push({ a: sorted[i].title, b: sorted[j].title });
      }
    }
  }

  const annotated = sorted.map((e) => ({
    ...e,
    isConflict: flagged.has(e.id),
  }));

  const dayStart = new Date();
  dayStart.setHours(8, 0, 0, 0);
  const dayEnd = new Date();
  dayEnd.setHours(19, 0, 0, 0);

  const merged: Array<[number, number]> = [];
  for (const e of sorted) {
    const s = Math.max(new Date(e.startIso).getTime(), dayStart.getTime());
    const en = Math.min(new Date(e.endIso).getTime(), dayEnd.getTime());
    if (en <= s) continue;
    if (merged.length === 0 || s > merged[merged.length - 1][1]) {
      merged.push([s, en]);
    } else {
      merged[merged.length - 1][1] = Math.max(
        merged[merged.length - 1][1],
        en
      );
    }
  }

  const focusBlocks: FocusBlock[] = [];
  let cursor = dayStart.getTime();
  for (const [bs, be] of merged) {
    const mins = Math.floor((bs - cursor) / 60000);
    if (mins >= 45) {
      focusBlocks.push({
        startIso: new Date(cursor).toISOString(),
        endIso: new Date(bs).toISOString(),
        durationMinutes: mins,
      });
    }
    cursor = Math.max(cursor, be);
  }
  const trailingMins = Math.floor((dayEnd.getTime() - cursor) / 60000);
  if (trailingMins >= 45) {
    focusBlocks.push({
      startIso: new Date(cursor).toISOString(),
      endIso: dayEnd.toISOString(),
      durationMinutes: trailingMins,
    });
  }

  return { annotated, conflicts, focusBlocks };
}

export function extractSafeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254'
    ) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

export function scoreLiveThreadsForVault(
  threads: TriagedThread[],
  vipSenders: string[]
): QuarantineItem[] {
  const vipSet = new Set(vipSenders.map((v) => v.trim().toLowerCase()));
  const promoRe =
    /\b(flash sale|% off|limited time|promo code|discount|shop now|special offer)\b/i;
  const coldRe =
    /\b(outbound pipeline|quick question about your|book \d+\+.*demos|open to a quick call|lead gen)\b/i;
  const receiptRe =
    /\b(your receipt|invoice\s*#?|payment received|paid automatically|order confirmation)\b/i;

  const items: QuarantineItem[] = [];
  for (const t of threads) {
    const sender = t.latestMessage.from.email.toLowerCase();
    if (vipSet.has(sender) || t.latestMessage.isFromMe) continue;

    let score = 0;
    const signals: string[] = [];
    let category: QuarantineItem['category'] = 'promo';
    const text = `${t.subject} ${t.snippet}`;
    const labels = t.latestMessage.labelIds;

    if (labels.includes('CATEGORY_PROMOTIONS')) {
      score += 45;
      signals.push('Gmail Promotions label');
    }
    if (t.latestMessage.hasBulkHeaders) {
      score += 20;
      signals.push('Bulk / List headers');
    }
    if (t.unsubscribeUrl) {
      score += 15;
      signals.push('List-Unsubscribe header');
    }
    if (promoRe.test(text)) {
      score += 30;
      signals.push('Promotional offer wording');
      category = 'promo';
    }
    if (coldRe.test(text)) {
      score += 55;
      signals.push('Cold outreach intent');
      category = 'cold_outreach';
    }
    if (receiptRe.test(text)) {
      score += 50;
      signals.push('Automated receipt / invoice');
      category = 'receipt';
    }

    if (score >= 60) {
      items.push({
        id: t.id,
        subject: t.subject,
        senderName: t.latestMessage.from.name,
        senderEmail: t.latestMessage.from.email,
        snippet: t.snippet,
        score: Math.min(100, score),
        category,
        signals,
        unsubscribeUrl: extractSafeHttpUrl(t.unsubscribeUrl),
        lastActivityMs: t.lastActivityMs,
        isInInbox: t.isInInbox,
      });
    }
  }
  return items.sort((a, b) => b.score - a.score);
}

export function createSimulationThreads(): TriagedThread[] {
  const mk = (
    id: string,
    subject: string,
    fromName: string,
    fromEmail: string,
    snippet: string,
    hoursAgo: number,
    bucket: TriagedThread['bucket'],
    reason: string,
    priority: number,
    isUnread: boolean,
    isFromMe: boolean,
    unsub: string | null = null
  ): TriagedThread => {
    const ms = hoursAgoMs(hoursAgo);
    return {
      id,
      subject,
      snippet,
      messages: [
        {
          id: `m-${id}`,
          threadId: id,
          internalDateMs: ms,
          dateFormatted: new Intl.DateTimeFormat('en-US', {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          }).format(new Date(ms)),
          from: {
            name: fromName,
            email: fromEmail,
            raw: `${fromName} <${fromEmail}>`,
          },
          to: [{ name: 'You', email: 'you@daybreak.local', raw: 'you@daybreak.local' }],
          cc: [],
          subject,
          snippet,
          textBody: `${snippet}\n\n[Dry-Run Simulation Thread]`,
          htmlBody: null,
          labelIds: isFromMe ? ['SENT'] : isUnread ? ['INBOX', 'UNREAD'] : ['INBOX'],
          isUnread,
          isFromMe,
          messageIdHeader: `<${id}@daybreak.local>`,
          referencesHeader: null,
          listUnsubscribeUrl: unsub,
          hasBulkHeaders: Boolean(unsub),
        },
      ],
      latestMessage: {
        id: `m-${id}`,
        threadId: id,
        internalDateMs: ms,
        dateFormatted: new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(ms)),
        from: {
          name: fromName,
          email: fromEmail,
          raw: `${fromName} <${fromEmail}>`,
        },
        to: [{ name: 'You', email: 'you@daybreak.local', raw: 'you@daybreak.local' }],
        cc: [],
        subject,
        snippet,
        textBody: `${snippet}\n\n[Dry-Run Simulation Thread]`,
        htmlBody: null,
        labelIds: isFromMe ? ['SENT'] : isUnread ? ['INBOX', 'UNREAD'] : ['INBOX'],
        isUnread,
        isFromMe,
        messageIdHeader: `<${id}@daybreak.local>`,
        referencesHeader: null,
        listUnsubscribeUrl: unsub,
        hasBulkHeaders: Boolean(unsub),
      },
      participantsSummary: isFromMe ? `You, ${fromName}` : fromName,
      bucket,
      autoBucket: bucket,
      isOverridden: false,
      triageReason: reason,
      priorityScore: priority,
      isUnread,
      isInInbox: !isFromMe,
      isStarred: false,
      lastActivityMs: ms,
      waitDurationMs: Date.now() - ms,
      unsubscribeUrl: unsub,
      gmailUrl: 'https://mail.google.com/',
    };
  };

  return [
    mk(
      'sim-thr-001',
      'Q1 Architecture Review — Need sign-off before 3pm',
      'Elena Vance',
      'elena.vance@acme-eng.com',
      'Could you review the service boundary diagram and confirm we can freeze the API contract today?',
      1.2,
      'action_needed',
      'VIP sender request',
      96,
      true,
      false
    ),
    mk(
      'sim-thr-002',
      'Research Internship Final Panel Availability',
      'Marcus Chen',
      'mchen@northstarlabs.io',
      'Would Thursday 10:30am or Friday 2pm work for your 45-minute technical panel?',
      3.5,
      'action_needed',
      'Direct question & action request',
      90,
      true,
      false
    ),
    mk(
      'sim-thr-003',
      'Re: Seed deck feedback & metrics slide',
      'Priya Nair',
      'priya@foundryvc.com',
      'Sent over the updated cohort retention chart. Let me know if you want the raw CSV.',
      54,
      'waiting_on_reply',
      'You sent the last message',
      70,
      false,
      true
    ),
    mk(
      'sim-thr-004',
      'The Pragmatic Dispatch #142: Agentic Reliability Patterns',
      'Pragmatic Dispatch',
      'digest@pragmaticdispatch.substack.com',
      'Why idempotency keys and human-in-the-loop gates beat autonomous loops in production.',
      4,
      'fyi_newsletter',
      'Unsubscribe header detected',
      25,
      true,
      false,
      'https://pragmaticdispatch.substack.com/action/unsubscribe'
    ),
  ];
}

export function createInitialAgentSnapshot(dryRun: boolean): AgentSnapshot {
  const baseEvents: CalendarEventItem[] = dryRun
    ? [
        {
          id: 'evt-001',
          title: 'Morning Architecture Sync',
          startIso: todayIsoAt(10, 0),
          endIso: todayIsoAt(10, 45),
          calendarName: 'Work',
          location: 'Google Meet',
          isConflict: false,
          isDeadline: false,
          attendees: ['elena.vance@acme-eng.com'],
        },
        {
          id: 'evt-002',
          title: '1:1 Mentor Check-in',
          startIso: todayIsoAt(10, 30),
          endIso: todayIsoAt(11, 15),
          calendarName: 'Personal',
          location: 'Room 4B',
          isConflict: false,
          isDeadline: false,
          attendees: ['mchen@northstarlabs.io'],
        },
        {
          id: 'evt-003',
          title: 'Deadline: Submit Q1 API Contract',
          startIso: todayIsoAt(15, 0),
          endIso: todayIsoAt(15, 30),
          calendarName: 'Deadlines',
          location: null,
          isConflict: false,
          isDeadline: true,
          attendees: [],
        },
        {
          id: 'evt-004',
          title: 'Design Critique & Launch Readiness',
          startIso: todayIsoAt(16, 0),
          endIso: todayIsoAt(17, 0),
          calendarName: 'Work',
          location: 'Studio B',
          isConflict: false,
          isDeadline: false,
          attendees: ['team@acme-eng.com'],
        },
      ]
    : [];

  const { annotated, focusBlocks } = computeConflictsAndFocus(baseEvents);

  return {
    backendConnected: false,
    dryRun,
    briefingNarrative: dryRun
      ? 'Simulation briefing ready: 2 action-needed threads (including 1 VIP sign-off before 3pm), 1 follow-up waiting 2d+, and 3 low-value items isolated in the Noise Vault. One morning calendar conflict requires resolution.'
      : 'Click Generate Briefing to synthesize your live Gmail queue, daily priorities, and watched source updates.',
    briefingGeneratedAt: dryRun ? new Date().toISOString() : null,
    quarantineItems: dryRun
      ? [
          {
            id: 'sim-q-001',
            subject: '48-HOUR FLASH SALE: Upgrade your desk setup — 40% off',
            senderName: 'MonoGear Deals',
            senderEmail: 'promo@monogear-deals.com',
            snippet: 'Limited time offer! Shop ergonomic monitor arms and save 40% with code FLASH40.',
            score: 92,
            category: 'promo',
            signals: ['Gmail Promotions label', 'List-Unsubscribe header', 'Promotional offer wording'],
            unsubscribeUrl: 'https://monogear-deals.com/unsub',
            lastActivityMs: hoursAgoMs(5),
            isInInbox: true,
          },
          {
            id: 'sim-q-002',
            subject: 'Quick question about your outbound pipeline',
            senderName: 'Tyler Brooks',
            senderEmail: 'tyler@growthblast-outbound.co',
            snippet: 'I noticed your team is hiring engineers — we book 20+ qualified demos/mo guaranteed.',
            score: 84,
            category: 'cold_outreach',
            signals: ['Campaign tracking header', 'Cold outreach intent', 'Low-reputation marketing sender'],
            unsubscribeUrl: null,
            lastActivityMs: hoursAgoMs(6.5),
            isInInbox: true,
          },
          {
            id: 'sim-q-003',
            subject: 'Your receipt from CloudCompute Inc. (#INV-88412)',
            senderName: 'CloudCompute Billing',
            senderEmail: 'no-reply@cloudcompute.example',
            snippet: 'Receipt for December 2026 usage: $24.18 paid automatically via card ending 4242.',
            score: 75,
            category: 'receipt',
            signals: ['Auto-submitted header', 'Automated receipt / invoice'],
            unsubscribeUrl: null,
            lastActivityMs: hoursAgoMs(10),
            isInInbox: true,
          },
        ]
      : [],
    events: annotated,
    focusBlocks,
    tasks: dryRun
      ? [
          {
            id: 'tsk-001',
            title: 'Confirm Q1 API boundary schema with Elena',
            dueDate: todayDateKey(),
            priority: 'high',
            status: 'open',
            estimatedMinutes: 45,
            sourceThreadId: 'sim-thr-001',
            rolledOverFrom: null,
          },
          {
            id: 'tsk-002',
            title: 'Send panel slot confirmation to Marcus',
            dueDate: todayDateKey(),
            priority: 'medium',
            status: 'open',
            estimatedMinutes: 15,
            sourceThreadId: 'sim-thr-002',
            rolledOverFrom: null,
          },
          {
            id: 'tsk-003',
            title: 'Draft release note for Daybreak v1 worker',
            dueDate: todayDateKey(),
            priority: 'low',
            status: 'done',
            estimatedMinutes: 30,
            sourceThreadId: null,
            rolledOverFrom: null,
          },
        ]
      : [],
    topPriorities: dryRun
      ? [
          {
            id: 'pri-1',
            title: 'Q1 Architecture Review — Need sign-off before 3pm',
            source: 'Email · Elena Vance (VIP)',
          },
          {
            id: 'pri-2',
            title: 'Research Internship Final Panel Availability',
            source: 'Email · Marcus Chen',
          },
          {
            id: 'pri-3',
            title: 'Deadline: Submit Q1 API Contract',
            source: 'Calendar · 3:00 PM',
          },
        ]
      : [],
    watchedSources: [
      {
        id: 'src-rss-eng',
        name: 'Engineering Blogs Digest',
        kind: 'rss',
        url: 'https://simonwillison.net/atom/everything/',
        priorityWeight: 85,
        enabled: true,
        lastFetchedAt: dryRun ? new Date().toISOString() : null,
      },
      {
        id: 'src-gh-fastapi',
        name: 'FastAPI Releases',
        kind: 'github',
        url: 'https://github.com/fastapi/fastapi/releases.atom',
        priorityWeight: 80,
        enabled: true,
        lastFetchedAt: dryRun ? new Date().toISOString() : null,
      },
      {
        id: 'src-jobs-ai',
        name: 'AI Engineering Internships',
        kind: 'jobs',
        url: 'https://boards.greenhouse.io/embed/job_board?for=anthropic',
        priorityWeight: 95,
        enabled: true,
        lastFetchedAt: dryRun ? new Date().toISOString() : null,
      },
      {
        id: 'src-web-gemini',
        name: 'Gemini API Changelog',
        kind: 'web_diff',
        url: 'https://ai.google.dev/gemini-api/docs/changelog',
        priorityWeight: 90,
        enabled: true,
        lastFetchedAt: dryRun ? new Date().toISOString() : null,
      },
    ],
    digestItems: dryRun
      ? [
          {
            id: 'wi-001',
            sourceId: 'src-jobs-ai',
            title: 'Applied AI Engineer Internship cohort opened (Summer 2027)',
            summary:
              'Roles prioritize tool-use evals, low-latency inference pipelines, and human-in-the-loop safety gates.',
            citationLabel: 'Engineering Careers Board',
            citationUrl: 'https://boards.greenhouse.io/',
            relevanceScore: 96,
            digestPeriod: 'morning',
            dedupeHash: 'sha256:jobs-2027',
          },
          {
            id: 'wi-002',
            sourceId: 'src-web-gemini',
            title: 'Changelog diff: structured JSON output stability note',
            summary:
              'Updated docs emphasize strict lowercase JSON Schema types and stateless single-turn synthesis.',
            citationLabel: 'Gemini API Changelog',
            citationUrl: 'https://ai.google.dev/gemini-api/docs/changelog',
            relevanceScore: 91,
            digestPeriod: 'morning',
            dedupeHash: 'sha256:gemini-diff-1',
          },
          {
            id: 'wi-003',
            sourceId: 'src-gh-fastapi',
            title: 'FastAPI 0.118.x released with improved OpenAPI 3.1 validation',
            summary:
              'Tighter Pydantic Union schema generation and faster dependency graph caching for background workers.',
            citationLabel: 'FastAPI Releases · GitHub',
            citationUrl: 'https://github.com/fastapi/fastapi/releases',
            relevanceScore: 88,
            digestPeriod: 'morning',
            dedupeHash: 'sha256:fastapi-0118',
          },
        ]
      : [],
    lastDigestKey: dryRun ? `digest:morning:${todayDateKey()}` : null,
    lastDigestDeduplicated: false,
    proposals: dryRun
      ? [
          {
            id: 'act-001',
            actionType: 'draft_reply',
            tier: 'draft_stage',
            status: 'pending',
            title: 'Draft reply to Marcus Chen with panel times',
            rationale:
              'Matches your open afternoon focus window and avoids the 10:30am conflict.',
            payload: {
              to: 'mchen@northstarlabs.io',
              subject: 'Re: Research Internship Final Panel Availability',
              body: 'Hi Marcus,\n\nFriday at 2:00 PM works cleanly on my side. Looking forward to speaking with the panel.\n\nBest,',
            },
            sourceId: 'sim-thr-002',
            createdAt: new Date(hoursAgoMs(1)).toISOString(),
          },
          {
            id: 'act-002',
            actionType: 'create_calendar_hold',
            tier: 'mutate_send_delete',
            status: 'pending',
            title: 'Hold 90 min focus block before 3pm API deadline',
            rationale:
              'Protects uninterrupted review time for Elena’s Q1 architecture sign-off.',
            payload: {
              title: 'Focus Block: Q1 API Sign-off',
              startIso: todayIsoAt(12, 30),
              endIso: todayIsoAt(14, 0),
            },
            sourceId: 'sim-thr-001',
            createdAt: new Date(hoursAgoMs(0.8)).toISOString(),
          },
          {
            id: 'act-003',
            actionType: 'quarantine_batch',
            tier: 'mutate_send_delete',
            status: 'pending',
            title: 'Archive 3 high-noise items from Noise Vault',
            rationale:
              'All scored ≥75/100 via Promotions, Cold Outreach, or Auto-Receipt headers.',
            payload: {
              threadIds: ['sim-q-001', 'sim-q-002', 'sim-q-003'],
              count: 3,
            },
            sourceId: null,
            createdAt: new Date(hoursAgoMs(0.5)).toISOString(),
          },
          {
            id: 'act-004',
            actionType: 'propose_meeting_slots',
            tier: 'draft_stage',
            status: 'pending',
            title: 'Propose rescheduled slot for 1:1 Mentor Check-in',
            rationale: 'Resolves today’s 10:30 AM overlap with Morning Architecture Sync.',
            payload: {
              conflict: 'Morning Architecture Sync vs. 1:1 Mentor Check-in',
              suggestedSlots: 'Today 11:30 AM · Today 1:30 PM · Tomorrow 10:00 AM',
            },
            sourceId: 'evt-002',
            createdAt: new Date(hoursAgoMs(0.4)).toISOString(),
          },
          {
            id: 'act-005',
            actionType: 'snooze_thread',
            tier: 'mutate_send_delete',
            status: 'pending',
            title: 'Snooze Pragmatic Dispatch #142 until evening',
            rationale: 'Non-urgent newsletter; keeps morning queue focused on VIP threads.',
            payload: {
              threadId: 'sim-thr-004',
              until: 'Today 6:00 PM',
            },
            sourceId: 'sim-thr-004',
            createdAt: new Date(hoursAgoMs(0.3)).toISOString(),
          },
          {
            id: 'act-006',
            actionType: 'create_task',
            tier: 'draft_stage',
            status: 'pending',
            title: 'Add follow-up task for Priya Nair cohort metrics CSV',
            rationale: 'Thread has been waiting on reply for over 2 days.',
            payload: {
              title: 'Send nudge to Priya Nair on seed deck metrics',
              dueDate: todayDateKey(),
              priority: 'medium',
            },
            sourceId: 'sim-thr-003',
            createdAt: new Date(hoursAgoMs(0.2)).toISOString(),
          },
        ]
      : [],
    preferences: {
      vipSenders: ['elena.vance@acme-eng.com', 'mchen@northstarlabs.io'],
      quietHoursStart: '21:00',
      quietHoursEnd: '08:00',
      timezone: 'America/Los_Angeles',
      toneRules:
        'Concise, direct, warm professional tone. Prefer bullet points for decisions and never commit to dates without checking focus blocks.',
      topicWeights: {
        engineering: 95,
        internships: 90,
        architecture: 85,
        newsletters: 35,
        promotions: 5,
      },
    },
    ephemeralSummaries: dryRun
      ? [
          {
            threadId: 'sim-thr-001',
            summary:
              'Elena requested final API boundary sign-off ahead of the 3:00 PM contract freeze.',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          },
          {
            threadId: 'sim-thr-003',
            summary:
              'Waiting 54h on Priya Nair after sharing updated cohort retention chart.',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          },
        ]
      : [],
    auditLogs: dryRun
      ? [
          {
            id: 'aud-init-1',
            actor: 'agent_worker',
            actionType: 'morning_briefing_generated',
            tier: 'read_digest',
            targetId: null,
            status: 'simulated',
            idempotencyKey: `briefing:${todayDateKey()}`,
            details: { mode: 'Dry-Run Simulation', threads: 7, conflicts: 1 },
            undoAvailable: false,
            createdAt: new Date(hoursAgoMs(0.6)).toISOString(),
          },
          {
            id: 'aud-init-2',
            actor: 'daybreak_agent',
            actionType: 'watcher_digest_run',
            tier: 'read_digest',
            targetId: 'dig-init',
            status: 'simulated',
            idempotencyKey: `digest:morning:${todayDateKey()}`,
            details: { newItems: 3, sources: 4 },
            undoAvailable: false,
            createdAt: new Date(hoursAgoMs(0.5)).toISOString(),
          },
        ]
      : [],
  };
}
