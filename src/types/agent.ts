export type AgentSection =
  | 'briefing'
  | 'inbox'
  | 'vault'
  | 'timeline'
  | 'watchers'
  | 'approvals'
  | 'memory'
  | 'audit';

export type PermissionTier =
  | 'read_digest'
  | 'draft_stage'
  | 'mutate_send_delete';

export type ProposalActionType =
  | 'draft_reply'
  | 'propose_meeting_slots'
  | 'create_calendar_hold'
  | 'snooze_thread'
  | 'quarantine_batch'
  | 'create_task';

export type WatcherKind = 'rss' | 'github' | 'jobs' | 'web_diff';

export interface QuarantineItem {
  id: string;
  subject: string;
  senderName: string;
  senderEmail: string;
  snippet: string;
  score: number;
  category: 'promo' | 'cold_outreach' | 'receipt' | 'spam';
  signals: string[];
  unsubscribeUrl: string | null;
  lastActivityMs: number;
  isInInbox: boolean;
}

export interface CalendarEventItem {
  id: string;
  title: string;
  startIso: string;
  endIso: string;
  calendarName: string;
  location: string | null;
  isConflict: boolean;
  isDeadline: boolean;
  attendees: string[];
}

export interface FocusBlock {
  startIso: string;
  endIso: string;
  durationMinutes: number;
}

export interface DailyTask {
  id: string;
  title: string;
  dueDate: string;
  priority: 'high' | 'medium' | 'low';
  status: 'open' | 'done' | 'rolled_over';
  estimatedMinutes: number;
  sourceThreadId: string | null;
  rolledOverFrom: string | null;
}

export interface PriorityItem {
  id: string;
  title: string;
  source: string;
}

export interface WatchedSource {
  id: string;
  name: string;
  kind: WatcherKind;
  url: string;
  priorityWeight: number;
  enabled: boolean;
  lastFetchedAt: string | null;
}

export interface WatcherDigestItem {
  id: string;
  sourceId: string;
  title: string;
  summary: string;
  citationLabel: string;
  citationUrl: string;
  relevanceScore: number;
  digestPeriod: 'morning' | 'evening';
  dedupeHash: string;
}

export interface ActionProposal {
  id: string;
  actionType: ProposalActionType;
  tier: PermissionTier;
  status: 'pending' | 'approved' | 'rejected' | 'executed';
  title: string;
  rationale: string;
  payload: Record<string, string | number | boolean | string[]>;
  sourceId: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface UserPreferences {
  vipSenders: string[];
  quietHoursStart: string;
  quietHoursEnd: string;
  timezone: string;
  toneRules: string;
  topicWeights: Record<string, number>;
}

export interface EphemeralSummary {
  threadId: string;
  summary: string;
  expiresAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  actionType: string;
  tier: PermissionTier;
  targetId: string | null;
  status: 'completed' | 'simulated' | 'blocked' | 'undone' | 'failed';
  idempotencyKey: string | null;
  details: Record<string, unknown>;
  undoAvailable: boolean;
  undoKind?: 'restore_quarantine' | 'delete_task' | 'delete_event';
  undoRefId?: string;
  undoRefIds?: string[];
  createdAt: string;
}

export interface AgentSnapshot {
  backendConnected: boolean;
  dryRun: boolean;
  briefingNarrative: string;
  briefingGeneratedAt: string | null;
  quarantineItems: QuarantineItem[];
  events: CalendarEventItem[];
  focusBlocks: FocusBlock[];
  tasks: DailyTask[];
  topPriorities: PriorityItem[];
  watchedSources: WatchedSource[];
  digestItems: WatcherDigestItem[];
  lastDigestKey: string | null;
  lastDigestDeduplicated: boolean;
  proposals: ActionProposal[];
  preferences: UserPreferences;
  ephemeralSummaries: EphemeralSummary[];
  auditLogs: AuditLogEntry[];
}
