import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Inbox,
  LogOut,
  MailOpen,
  Menu,
  RefreshCw,
  Rss,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AgentSection,
  AgentSnapshot,
  ActionProposal,
  AuditLogEntry,
  DailyTask,
  QuarantineItem,
  UserPreferences,
  WatchedSource,
  WatcherKind,
} from '../types/agent';
import type {
  BucketFilter,
  LookbackDays,
  PendingMutation,
  TriageBucket,
  TriagedThread,
} from '../types/gmail';
import {
  AuthExpiredError,
  archiveThreads,
  fetchGmailProfile,
  fetchTriagedThreads,
  formatRelativeAge,
  formatWaitDuration,
  sendThreadReply,
  setThreadsReadState,
  trashThreads,
} from '../lib/gmailApi';
import {
  computeConflictsAndFocus,
  createInitialAgentSnapshot,
  createSimulationThreads,
  scoreLiveThreadsForVault,
  todayDateKey,
} from '../lib/agentFixtures';
import { callPythonApi, checkPythonBackendHealth } from '../lib/agentClient';
import { ConfirmMutationModal } from './ConfirmMutationModal';
import { ThreadDetailPane } from './ThreadDetailPane';
import { BriefingView } from './views/BriefingView';
import { NoiseVaultView } from './views/NoiseVaultView';
import { TimelineView } from './views/TimelineView';
import { WatchersView } from './views/WatchersView';
import { ApprovalsView } from './views/ApprovalsView';
import { MemoryView } from './views/MemoryView';
import { AuditLogView } from './views/AuditLogView';

interface AgentWorkspaceProps {
  user: User | null;
  accessToken: string | null;
  simulationMode: boolean;
  onAuthExpired: (notice: string) => void;
  onSignOut: () => void;
}

const BUCKET_META: Record<TriageBucket, { label: string; accentText: string }> =
  {
    action_needed: { label: 'Action Needed', accentText: 'text-red-700' },
    waiting_on_reply: { label: 'Waiting on Reply', accentText: 'text-amber-700' },
    fyi_newsletter: { label: 'FYI Newsletters', accentText: 'text-slate-600' },
  };

const SECTION_LABELS: Record<AgentSection, string> = {
  briefing: 'Morning Briefing',
  inbox: 'Inbox Triage',
  vault: 'Noise Vault',
  timeline: 'Timeline & Plan',
  watchers: 'Watched Sources',
  approvals: 'Approval Queue',
  memory: 'Memory & Rules',
  audit: 'Audit Log',
};

type AgentConfirmState =
  | { kind: 'proposal'; proposal: ActionProposal }
  | { kind: 'vault_batch'; action: 'archive' | 'trash'; items: QuarantineItem[] }
  | { kind: 'reset_memory' }
  | null;

export const AgentWorkspace: React.FC<AgentWorkspaceProps> = ({
  user,
  accessToken,
  simulationMode,
  onAuthExpired,
  onSignOut,
}) => {
  const [section, setSection] = useState<AgentSection>('briefing');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [userEmail, setUserEmail] = useState(
    user?.email || (simulationMode ? 'simulation@daybreak.local' : '')
  );

  // Agent snapshot (Briefing, Vault, Timeline, Watchers, Approvals, Memory, Audit)
  const [snapshot, setSnapshot] = useState<AgentSnapshot>(() =>
    createInitialAgentSnapshot(simulationMode)
  );
  const [isGeneratingBriefing, setIsGeneratingBriefing] = useState(false);
  const [isRunningDigest, setIsRunningDigest] = useState(false);
  const [agentConfirm, setAgentConfirm] = useState<AgentConfirmState>(null);

  // Preserved Gmail Triage state
  const [lookbackDays, setLookbackDays] = useState<LookbackDays>(14);
  const [inboxFilter, setInboxFilter] = useState<BucketFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [threads, setThreads] = useState<TriagedThread[]>(() =>
    simulationMode ? createSimulationThreads() : []
  );
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(() =>
    simulationMode ? 'sim-thr-001' : null
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [isLoadingInbox, setIsLoadingInbox] = useState(!simulationMode);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [pendingMutation, setPendingMutation] =
    useState<PendingMutation | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [toastNotice, setToastNotice] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastNotice(msg);
    window.setTimeout(() => setToastNotice(null), 2600);
  }, []);

  const appendLocalAudit = useCallback(
    (entry: Omit<AuditLogEntry, 'id' | 'createdAt'>) => {
      const full: AuditLogEntry = {
        ...entry,
        id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      setSnapshot((prev) => ({
        ...prev,
        auditLogs: [full, ...prev.auditLogs],
      }));
    },
    []
  );

  // Probe optional Python FastAPI backend cleanly on mount
  useEffect(() => {
    let active = true;
    checkPythonBackendHealth().then((status) => {
      if (!active) return;
      if (status.connected) {
        setSnapshot((prev) => ({ ...prev, backendConnected: true }));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Load live Gmail threads when authenticated with Google
  const loadInbox = useCallback(async () => {
    if (simulationMode || !accessToken) {
      setIsLoadingInbox(false);
      return;
    }
    setIsLoadingInbox(true);
    setInboxError(null);
    try {
      const profile = await fetchGmailProfile(accessToken);
      const email = profile.emailAddress || user?.email || '';
      setUserEmail(email);

      const data = await fetchTriagedThreads(
        accessToken,
        email,
        lookbackDays,
        {}
      );
      setThreads(data);
      setSelectedThreadId((prev) =>
        prev && data.some((t) => t.id === prev) ? prev : data[0]?.id ?? null
      );

      // Feed live threads through the Noise Vault scoring firewall
      const vaultItems = scoreLiveThreadsForVault(
        data,
        snapshot.preferences.vipSenders
      );
      setSnapshot((prev) => ({
        ...prev,
        quarantineItems: vaultItems,
      }));
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired(err.message);
        return;
      }
      setInboxError(
        err instanceof Error ? err.message : 'Failed to load Gmail threads.'
      );
    } finally {
      setIsLoadingInbox(false);
    }
  }, [
    simulationMode,
    accessToken,
    lookbackDays,
    user?.email,
    onAuthExpired,
    snapshot.preferences.vipSenders,
  ]);

  useEffect(() => {
    if (!simulationMode && accessToken) {
      loadInbox();
    }
  }, [simulationMode, accessToken, lookbackDays]);

  const actionThreads = useMemo(
    () => threads.filter((t) => t.bucket === 'action_needed'),
    [threads]
  );
  const waitingThreads = useMemo(
    () => threads.filter((t) => t.bucket === 'waiting_on_reply'),
    [threads]
  );
  const fyiThreads = useMemo(
    () => threads.filter((t) => t.bucket === 'fyi_newsletter'),
    [threads]
  );

  const visibleThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list =
      inboxFilter === 'action_needed'
        ? actionThreads
        : inboxFilter === 'waiting_on_reply'
          ? waitingThreads
          : inboxFilter === 'fyi_newsletter'
            ? fyiThreads
            : threads;
    if (!q) return list;
    return list.filter(
      (t) =>
        t.subject.toLowerCase().includes(q) ||
        t.participantsSummary.toLowerCase().includes(q) ||
        t.snippet.toLowerCase().includes(q)
    );
  }, [inboxFilter, actionThreads, waitingThreads, fyiThreads, threads, searchQuery]);

  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );

  const handleChangeBucket = (threadId: string, newBucket: TriageBucket) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              bucket: newBucket,
              isOverridden: newBucket !== t.autoBucket,
              triageReason: 'Moved manually',
            }
          : t
      )
    );
    appendLocalAudit({
      actor: 'user',
      actionType: 'thread_reassigned',
      tier: 'draft_stage',
      targetId: threadId,
      status: simulationMode ? 'simulated' : 'completed',
      idempotencyKey: null,
      details: { bucket: newBucket },
      undoAvailable: false,
    });
    showToast(`Moved thread to ${BUCKET_META[newBucket].label}`);
  };

  // Explicit confirmation execution for Inbox mutations (live Gmail or simulation)
  const handleConfirmInboxMutation = async () => {
    if (!pendingMutation) return;
    setIsMutating(true);
    setMutationError(null);

    try {
      if (!simulationMode && accessToken) {
        if (pendingMutation.kind === 'archive') {
          await archiveThreads(accessToken, pendingMutation.threadIds);
        } else if (pendingMutation.kind === 'mark_read') {
          await setThreadsReadState(
            accessToken,
            pendingMutation.threadIds,
            pendingMutation.markAsRead
          );
        } else if (pendingMutation.kind === 'trash') {
          await trashThreads(accessToken, pendingMutation.threadIds);
        } else if (pendingMutation.kind === 'send_reply') {
          await sendThreadReply(accessToken, {
            threadId: pendingMutation.threadId,
            to: pendingMutation.to,
            subject: pendingMutation.subject,
            body: pendingMutation.body,
            inReplyTo: pendingMutation.inReplyTo,
            references: pendingMutation.references,
          });
          if (pendingMutation.archiveAfterSend) {
            await archiveThreads(accessToken, [pendingMutation.threadId]);
          }
        }
      }

      if (
        pendingMutation.kind === 'archive' ||
        pendingMutation.kind === 'trash'
      ) {
        const ids = new Set(pendingMutation.threadIds);
        setThreads((prev) => prev.filter((t) => !ids.has(t.id)));
        setCheckedIds(new Set());
        if (selectedThreadId && ids.has(selectedThreadId)) {
          setSelectedThreadId(null);
        }
      } else if (pendingMutation.kind === 'mark_read') {
        const ids = new Set(pendingMutation.threadIds);
        setThreads((prev) =>
          prev.map((t) =>
            ids.has(t.id) ? { ...t, isUnread: !pendingMutation.markAsRead } : t
          )
        );
      } else if (
        pendingMutation.kind === 'send_reply' &&
        pendingMutation.archiveAfterSend
      ) {
        setThreads((prev) =>
          prev.filter((t) => t.id !== pendingMutation.threadId)
        );
      }

      appendLocalAudit({
        actor: 'user_confirmed',
        actionType: `gmail_${pendingMutation.kind}`,
        tier: 'mutate_send_delete',
        targetId:
          pendingMutation.kind === 'send_reply'
            ? pendingMutation.threadId
            : pendingMutation.threadIds.join(','),
        status: simulationMode ? 'simulated' : 'completed',
        idempotencyKey: `gmail:${pendingMutation.kind}:${Date.now()}`,
        details: {
          mode: simulationMode ? 'simulation' : 'live',
        },
        undoAvailable: false,
      });

      setPendingMutation(null);
      showToast(
        simulationMode
          ? 'Confirmed and logged (Simulation Mode)'
          : 'Updated Gmail and logged to Audit Trail'
      );
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        setPendingMutation(null);
        onAuthExpired(err.message);
        return;
      }
      setMutationError(
        err instanceof Error ? err.message : 'Mutation failed.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  // Morning Briefing Generator (uses Python API when online, local engine otherwise)
  const handleGenerateBriefing = async () => {
    setIsGeneratingBriefing(true);
    const key = `briefing:${todayDateKey()}`;
    try {
      if (snapshot.backendConnected) {
        try {
          const data = await callPythonApi<{
            narrative: string;
            generated_at: string;
          }>(
            '/briefing/morning',
            {
              method: 'POST',
              body: JSON.stringify({
                dry_run: simulationMode,
                idempotency_key: key,
              }),
            },
            accessToken
          );
          setSnapshot((prev) => ({
            ...prev,
            briefingNarrative: data.narrative,
            briefingGeneratedAt: data.generated_at,
          }));
          showToast('Morning briefing generated via Python API');
        } catch {
          // Fall through cleanly to local synthesis
        }
      }

      const conflicts = snapshot.events.filter((e) => e.isConflict).length;
      const narrative = `Morning briefing updated: ${actionThreads.length} action-needed thread(s), ${waitingThreads.length} waiting on reply, ${fyiThreads.length} FYI newsletter(s), and ${snapshot.quarantineItems.filter((q) => q.isInInbox).length} item(s) isolated in the Noise Vault. ${conflicts > 0 ? `${conflicts} overlapping calendar event(s) flagged.` : 'No calendar conflicts detected.'}`;
      setSnapshot((prev) => ({
        ...prev,
        briefingNarrative: narrative,
        briefingGeneratedAt: new Date().toISOString(),
        topPriorities: [
          ...actionThreads.slice(0, 2).map((t) => ({
            id: `pri-${t.id}`,
            title: t.subject,
            source: `Email · ${t.participantsSummary}`,
          })),
          ...prev.tasks
            .filter((tk) => tk.status !== 'done')
            .slice(0, 2)
            .map((tk) => ({
              id: `pri-${tk.id}`,
              title: tk.title,
              source: `Task · ${tk.priority}`,
            })),
        ].slice(0, 3),
      }));

      appendLocalAudit({
        actor: 'daybreak_agent',
        actionType: 'morning_briefing_generated',
        tier: 'read_digest',
        targetId: null,
        status: simulationMode ? 'simulated' : 'completed',
        idempotencyKey: key,
        details: {
          actionCount: actionThreads.length,
          waitingCount: waitingThreads.length,
        },
        undoAvailable: false,
      });
      showToast('Morning briefing updated');
    } finally {
      setIsGeneratingBriefing(false);
    }
  };

  // Watched Sources Digest Runner (idempotent per period + day)
  const handleRunDigest = async (period: 'morning' | 'evening') => {
    setIsRunningDigest(true);
    const key = `digest:${period}:${todayDateKey()}`;
    try {
      const alreadyRan = snapshot.lastDigestKey === key;
      if (snapshot.backendConnected) {
        try {
          await callPythonApi('/digests/run', {
            method: 'POST',
            body: JSON.stringify({
              period,
              dry_run: simulationMode,
              idempotency_key: key,
            }),
          });
        } catch {
          // fallback locally
        }
      }
      setSnapshot((prev) => ({
        ...prev,
        lastDigestKey: key,
        lastDigestDeduplicated: alreadyRan,
      }));
      appendLocalAudit({
        actor: 'agent_worker',
        actionType: `watcher_digest_${period}`,
        tier: 'read_digest',
        targetId: key,
        status: simulationMode ? 'simulated' : 'completed',
        idempotencyKey: key,
        details: { deduplicated: alreadyRan },
        undoAvailable: false,
      });
      showToast(
        alreadyRan
          ? 'Digest already ran today (deduplicated)'
          : `${period === 'morning' ? 'Morning' : 'Evening'} digest completed`
      );
    } finally {
      setIsRunningDigest(false);
    }
  };

  const handleAddSource = (src: {
    name: string;
    kind: WatcherKind;
    url: string;
    priorityWeight: number;
  }) => {
    const newSource: WatchedSource = {
      id: `src-${Date.now().toString(36)}`,
      name: src.name,
      kind: src.kind,
      url: src.url,
      priorityWeight: src.priorityWeight,
      enabled: true,
      lastFetchedAt: null,
    };
    setSnapshot((prev) => ({
      ...prev,
      watchedSources: [newSource, ...prev.watchedSources],
    }));
    showToast(`Added watcher: ${src.name}`);
  };

  const handleToggleSource = (id: string) => {
    setSnapshot((prev) => ({
      ...prev,
      watchedSources: prev.watchedSources.map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s
      ),
    }));
  };

  const handleDeleteSource = (id: string) => {
    setSnapshot((prev) => ({
      ...prev,
      watchedSources: prev.watchedSources.filter((s) => s.id !== id),
    }));
    showToast('Watcher removed');
  };

  // Tasks & Rollover
  const handleCreateTask = (
    title: string,
    priority: DailyTask['priority']
  ) => {
    const task: DailyTask = {
      id: `tsk-${Date.now().toString(36)}`,
      title,
      dueDate: todayDateKey(),
      priority,
      status: 'open',
      estimatedMinutes: 30,
      sourceThreadId: null,
      rolledOverFrom: null,
    };
    setSnapshot((prev) => ({ ...prev, tasks: [task, ...prev.tasks] }));
    appendLocalAudit({
      actor: 'user',
      actionType: 'create_task',
      tier: 'draft_stage',
      targetId: task.id,
      status: simulationMode ? 'simulated' : 'completed',
      idempotencyKey: null,
      details: { title },
      undoAvailable: true,
      undoKind: 'delete_task',
      undoRefId: task.id,
    });
  };

  const handleToggleTask = (taskId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? { ...t, status: t.status === 'done' ? 'open' : 'done' }
          : t
      ),
    }));
  };

  const handleRunRollover = () => {
    const today = todayDateKey();
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    let count = 0;
    setSnapshot((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => {
        if (t.status === 'open' && t.dueDate <= today) {
          count += 1;
          return {
            ...t,
            dueDate: tomorrow,
            status: 'rolled_over',
            rolledOverFrom: today,
          };
        }
        return t;
      }),
    }));
    appendLocalAudit({
      actor: 'user',
      actionType: 'eod_task_rollover',
      tier: 'draft_stage',
      targetId: null,
      status: simulationMode ? 'simulated' : 'completed',
      idempotencyKey: `rollover:${today}`,
      details: { rolledOver: count, toDate: tomorrow },
      undoAvailable: false,
    });
    showToast(`Rolled over ${count} unfinished task(s) to ${tomorrow}`);
  };

  // Approval Queue & Agent Confirmations
  const executeProposalConfirmed = (proposal: ActionProposal) => {
    const now = new Date().toISOString();
    let undoKind: AuditLogEntry['undoKind'];
    let undoRefId: string | undefined;
    let undoRefIds: string[] | undefined;

    if (proposal.actionType === 'create_calendar_hold') {
      const evtId = `hold-${Date.now().toString(36)}`;
      const startIso = String(proposal.payload.startIso || now);
      const endIso = String(proposal.payload.endIso || now);
      const nextEvents = [
        ...snapshot.events,
        {
          id: evtId,
          title: String(proposal.payload.title || proposal.title),
          startIso,
          endIso,
          calendarName: 'Focus Holds',
          location: null,
          isConflict: false,
          isDeadline: false,
          attendees: [],
        },
      ];
      const { annotated, focusBlocks } = computeConflictsAndFocus(nextEvents);
      setSnapshot((prev) => ({
        ...prev,
        events: annotated,
        focusBlocks,
        proposals: prev.proposals.map((p) =>
          p.id === proposal.id
            ? { ...p, status: 'executed', resolvedAt: now }
            : p
        ),
      }));
      undoKind = 'delete_event';
      undoRefId = evtId;
    } else if (proposal.actionType === 'quarantine_batch') {
      const ids = Array.isArray(proposal.payload.threadIds)
        ? proposal.payload.threadIds
        : [];
      const idSet = new Set(ids);
      setSnapshot((prev) => ({
        ...prev,
        quarantineItems: prev.quarantineItems.map((q) =>
          idSet.has(q.id) ? { ...q, isInInbox: false } : q
        ),
        proposals: prev.proposals.map((p) =>
          p.id === proposal.id
            ? { ...p, status: 'executed', resolvedAt: now }
            : p
        ),
      }));
      undoKind = 'restore_quarantine';
      undoRefIds = ids;
    } else if (proposal.actionType === 'create_task') {
      const tskId = `tsk-${Date.now().toString(36)}`;
      setSnapshot((prev) => ({
        ...prev,
        tasks: [
          {
            id: tskId,
            title: String(proposal.payload.title || proposal.title),
            dueDate: String(proposal.payload.dueDate || todayDateKey()),
            priority: 'medium',
            status: 'open',
            estimatedMinutes: 30,
            sourceThreadId: proposal.sourceId,
            rolledOverFrom: null,
          },
          ...prev.tasks,
        ],
        proposals: prev.proposals.map((p) =>
          p.id === proposal.id
            ? { ...p, status: 'executed', resolvedAt: now }
            : p
        ),
      }));
      undoKind = 'delete_task';
      undoRefId = tskId;
    } else {
      setSnapshot((prev) => ({
        ...prev,
        proposals: prev.proposals.map((p) =>
          p.id === proposal.id
            ? { ...p, status: 'executed', resolvedAt: now }
            : p
        ),
      }));
    }

    appendLocalAudit({
      actor:
        proposal.tier === 'mutate_send_delete'
          ? 'user_confirmed'
          : 'agent_auto',
      actionType: proposal.actionType,
      tier: proposal.tier,
      targetId: proposal.id,
      status: simulationMode ? 'simulated' : 'completed',
      idempotencyKey: `exec:${proposal.id}`,
      details: { title: proposal.title },
      undoAvailable: Boolean(undoKind),
      undoKind,
      undoRefId,
      undoRefIds,
    });
    showToast(`Executed: ${proposal.title}`);
  };

  const handleApproveProposal = (proposal: ActionProposal) => {
    if (proposal.tier === 'mutate_send_delete') {
      setAgentConfirm({ kind: 'proposal', proposal });
      return;
    }
    executeProposalConfirmed(proposal);
  };

  const handleRejectProposal = (proposal: ActionProposal) => {
    setSnapshot((prev) => ({
      ...prev,
      proposals: prev.proposals.map((p) =>
        p.id === proposal.id
          ? { ...p, status: 'rejected', resolvedAt: new Date().toISOString() }
          : p
      ),
    }));
    showToast('Proposal dismissed');
  };

  const handleExecuteAgentConfirm = async () => {
    if (!agentConfirm) return;
    if (agentConfirm.kind === 'proposal') {
      executeProposalConfirmed(agentConfirm.proposal);
    } else if (agentConfirm.kind === 'vault_batch') {
      const ids = agentConfirm.items.map((i) => i.id);
      if (!simulationMode && accessToken) {
        try {
          if (agentConfirm.action === 'archive') {
            await archiveThreads(accessToken, ids);
          } else {
            await trashThreads(accessToken, ids);
          }
        } catch (err) {
          if (err instanceof AuthExpiredError) {
            onAuthExpired(err.message);
            setAgentConfirm(null);
            return;
          }
        }
      }
      const idSet = new Set(ids);
      setSnapshot((prev) => ({
        ...prev,
        quarantineItems: prev.quarantineItems.map((q) =>
          idSet.has(q.id) ? { ...q, isInInbox: false } : q
        ),
      }));
      appendLocalAudit({
        actor: 'user_confirmed',
        actionType: `quarantine_${agentConfirm.action}`,
        tier: 'mutate_send_delete',
        targetId: ids.join(','),
        status: simulationMode ? 'simulated' : 'completed',
        idempotencyKey: `vault:${agentConfirm.action}:${Date.now()}`,
        details: { count: ids.length },
        undoAvailable: agentConfirm.action === 'archive',
        undoKind:
          agentConfirm.action === 'archive' ? 'restore_quarantine' : undefined,
        undoRefIds: ids,
      });
      showToast(
        `${agentConfirm.action === 'archive' ? 'Archived' : 'Trashed'} ${ids.length} quarantined item(s)`
      );
    } else if (agentConfirm.kind === 'reset_memory') {
      const fresh = createInitialAgentSnapshot(simulationMode);
      setSnapshot((prev) => ({
        ...prev,
        preferences: fresh.preferences,
        ephemeralSummaries: [],
      }));
      appendLocalAudit({
        actor: 'user_confirmed',
        actionType: 'memory_reset',
        tier: 'mutate_send_delete',
        targetId: null,
        status: simulationMode ? 'simulated' : 'completed',
        idempotencyKey: null,
        details: { resetDefaults: true },
        undoAvailable: false,
      });
      showToast('Memory reset to defaults');
    }
    setAgentConfirm(null);
  };

  const handleUndoAudit = (entry: AuditLogEntry) => {
    if (!entry.undoKind) return;
    setSnapshot((prev) => {
      let nextEvents = prev.events;
      let nextTasks = prev.tasks;
      let nextVault = prev.quarantineItems;

      if (entry.undoKind === 'delete_event' && entry.undoRefId) {
        nextEvents = prev.events.filter((e) => e.id !== entry.undoRefId);
      } else if (entry.undoKind === 'delete_task' && entry.undoRefId) {
        nextTasks = prev.tasks.filter((t) => t.id !== entry.undoRefId);
      } else if (entry.undoKind === 'restore_quarantine' && entry.undoRefIds) {
        const restoreSet = new Set(entry.undoRefIds);
        nextVault = prev.quarantineItems.map((q) =>
          restoreSet.has(q.id) ? { ...q, isInInbox: true } : q
        );
      }

      const { annotated, focusBlocks } = computeConflictsAndFocus(nextEvents);
      return {
        ...prev,
        events: annotated,
        focusBlocks,
        tasks: nextTasks,
        quarantineItems: nextVault,
        auditLogs: prev.auditLogs.map((l) =>
          l.id === entry.id
            ? { ...l, status: 'undone', undoAvailable: false }
            : l
        ),
      };
    });
    showToast('Action undone');
  };

  const handleSavePreferences = (prefs: UserPreferences) => {
    setSnapshot((prev) => ({ ...prev, preferences: prefs }));
    appendLocalAudit({
      actor: 'user',
      actionType: 'preferences_updated',
      tier: 'draft_stage',
      targetId: null,
      status: simulationMode ? 'simulated' : 'completed',
      idempotencyKey: null,
      details: { vipCount: prefs.vipSenders.length },
      undoAvailable: false,
    });
  };

  const pendingApprovalsCount = snapshot.proposals.filter(
    (p) => p.status === 'pending'
  ).length;
  const vaultActiveCount = snapshot.quarantineItems.filter(
    (q) => q.isInInbox
  ).length;

  const navItems: Array<{
    id: AgentSection;
    label: string;
    icon: React.FC<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'briefing', label: 'Morning Briefing', icon: Sparkles },
    {
      id: 'inbox',
      label: 'Inbox Triage',
      icon: Inbox,
      count: actionThreads.length,
    },
    {
      id: 'vault',
      label: 'Noise Vault',
      icon: ShieldAlert,
      count: vaultActiveCount,
    },
    { id: 'timeline', label: 'Timeline & Plan', icon: CalendarClock },
    {
      id: 'watchers',
      label: 'Watched Sources',
      icon: Rss,
      count: snapshot.digestItems.length,
    },
    {
      id: 'approvals',
      label: 'Approval Queue',
      icon: CheckCircle2,
      count: pendingApprovalsCount,
    },
    { id: 'memory', label: 'Memory & Rules', icon: SlidersHorizontal },
    { id: 'audit', label: 'Audit Log', icon: ClipboardList },
  ];

  const sidebar = (
    <div className="h-full flex flex-col bg-white border-r border-slate-200">
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Daybreak
        </span>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors ${
                active
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-700 hover:bg-slate-50 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-blue-600' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="font-mono tabular-nums text-xs text-slate-500">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}

        {section === 'inbox' && (
          <div className="px-3 pt-4 mt-4 border-t border-slate-200 space-y-2">
            <p className="text-xs font-medium text-slate-500">
              Inbox Lookback
            </p>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              {([7, 14, 30] as LookbackDays[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setLookbackDays(d)}
                  className={`py-1 text-xs font-mono tabular-nums font-medium rounded-md ${
                    lookbackDays === d
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 truncate">
            {simulationMode
              ? 'Dry-Run Simulation'
              : user?.displayName || 'Connected Gmail'}
          </p>
          <p className="text-xs text-slate-500 truncate">{userEmail}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{simulationMode ? 'Exit Simulation' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full flex bg-slate-50 text-slate-900 overflow-hidden">
      <aside className="hidden lg:block w-64 shrink-0 h-full">{sidebar}</aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] h-full z-10">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                Daybreak Agent
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {SECTION_LABELS[section]}
              </h1>
              <span className="hidden md:inline text-xs text-slate-400 whitespace-nowrap ml-1">
                · {simulationMode ? 'Simulation' : 'Live Gmail'}
                {snapshot.backendConnected ? ' · Python API' : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {section === 'inbox' && (
              <>
                <div className="relative hidden md:block w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search threads…"
                    className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={loadInbox}
                  disabled={isLoadingInbox || simulationMode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoadingInbox ? 'animate-spin' : ''}`}
                  />
                  <span>Sync</span>
                </button>
                {fyiThreads.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPendingMutation({
                        kind: 'archive',
                        threadIds: fyiThreads.map((t) => t.id),
                        subjects: fyiThreads.map((t) => t.subject),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Clear FYI ({fyiThreads.length})</span>
                  </button>
                )}
              </>
            )}
          </div>
        </header>

        {/* Active Section Body */}
        {section === 'briefing' && (
          <BriefingView
            snapshot={snapshot}
            actionCount={actionThreads.length}
            waitingCount={waitingThreads.length}
            fyiCount={fyiThreads.length}
            isGenerating={isGeneratingBriefing}
            onGenerateBriefing={handleGenerateBriefing}
            onNavigate={setSection}
          />
        )}

        {section === 'inbox' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Preserved 3-group segmented filter bar */}
            <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center gap-2 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'all', label: `All (${threads.length})` },
                  {
                    id: 'action_needed',
                    label: `Action Needed (${actionThreads.length})`,
                  },
                  {
                    id: 'waiting_on_reply',
                    label: `Waiting on Reply (${waitingThreads.length})`,
                  },
                  {
                    id: 'fyi_newsletter',
                    label: `FYI Newsletters (${fyiThreads.length})`,
                  },
                ] as Array<{ id: BucketFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInboxFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    inboxFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              {checkedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const selected = threads.filter((t) =>
                      checkedIds.has(t.id)
                    );
                    setPendingMutation({
                      kind: 'archive',
                      threadIds: selected.map((t) => t.id),
                      subjects: selected.map((t) => t.subject),
                    });
                  }}
                  className="ml-auto px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0"
                >
                  Archive Selected ({checkedIds.size})
                </button>
              )}
            </div>

            <div className="flex-1 flex min-h-0 overflow-hidden">
              <div className="w-full lg:w-[420px] xl:w-[460px] shrink-0 border-r border-slate-200 bg-white overflow-y-auto">
                {inboxError && (
                  <div className="m-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                    {inboxError}
                  </div>
                )}
                {isLoadingInbox ? (
                  <div className="p-6 text-sm text-slate-500">
                    Loading Gmail threads…
                  </div>
                ) : visibleThreads.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No threads match this filter.
                  </div>
                ) : (
                  visibleThreads.map((thread) => {
                    const isSelected = selectedThreadId === thread.id;
                    const isChecked = checkedIds.has(thread.id);
                    return (
                      <div
                        key={thread.id}
                        onClick={() => {
                          setSelectedThreadId(thread.id);
                          setMobileDetailOpen(true);
                        }}
                        className={`flex items-start gap-3 px-4 py-3.5 border-b border-slate-200 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className="pt-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setCheckedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(thread.id)) next.delete(thread.id);
                                else next.add(thread.id);
                                return next;
                              })
                            }
                            aria-label={`Select ${thread.subject}`}
                            className="rounded border-slate-300 text-blue-600"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-sm truncate ${
                                thread.isUnread
                                  ? 'font-semibold text-slate-900'
                                  : 'font-medium text-slate-700'
                              }`}
                            >
                              {thread.participantsSummary}
                            </span>
                            <span className="font-mono tabular-nums text-xs text-slate-500 shrink-0">
                              {thread.bucket === 'waiting_on_reply'
                                ? `Wait ${formatWaitDuration(thread.waitDurationMs)}`
                                : formatRelativeAge(thread.lastActivityMs)}
                            </span>
                          </div>
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {thread.subject}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            {thread.snippet}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            <span
                              className={`font-medium ${BUCKET_META[thread.bucket].accentText}`}
                            >
                              {BUCKET_META[thread.bucket].label}
                            </span>
                            {' · '}
                            {thread.triageReason}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hidden lg:flex flex-1 min-w-0 flex-col bg-white">
                <ThreadDetailPane
                  thread={selectedThread}
                  userEmail={userEmail}
                  onRequestMutation={(mut) => {
                    setMutationError(null);
                    setPendingMutation(mut);
                  }}
                  onChangeBucket={handleChangeBucket}
                />
              </div>
            </div>
          </div>
        )}

        {section === 'vault' && (
          <NoiseVaultView
            items={snapshot.quarantineItems}
            onRequestBatchAction={(action, items) =>
              setAgentConfirm({ kind: 'vault_batch', action, items })
            }
            onPromoteToInbox={(item) => {
              setSnapshot((prev) => ({
                ...prev,
                quarantineItems: prev.quarantineItems.filter(
                  (q) => q.id !== item.id
                ),
              }));
              showToast('Removed from Noise Vault');
            }}
          />
        )}

        {section === 'timeline' && (
          <TimelineView
            events={snapshot.events}
            focusBlocks={snapshot.focusBlocks}
            tasks={snapshot.tasks}
            topPriorities={snapshot.topPriorities}
            onCreateTask={handleCreateTask}
            onToggleTask={handleToggleTask}
            onRunRollover={handleRunRollover}
          />
        )}

        {section === 'watchers' && (
          <WatchersView
            sources={snapshot.watchedSources}
            digestItems={snapshot.digestItems}
            lastDigestKey={snapshot.lastDigestKey}
            lastDigestDeduplicated={snapshot.lastDigestDeduplicated}
            isRunningDigest={isRunningDigest}
            onAddSource={handleAddSource}
            onToggleSource={handleToggleSource}
            onDeleteSource={handleDeleteSource}
            onRunDigest={handleRunDigest}
          />
        )}

        {section === 'approvals' && (
          <ApprovalsView
            proposals={snapshot.proposals}
            onApproveProposal={handleApproveProposal}
            onRejectProposal={handleRejectProposal}
          />
        )}

        {section === 'memory' && (
          <MemoryView
            preferences={snapshot.preferences}
            ephemeralSummaries={snapshot.ephemeralSummaries}
            onSavePreferences={handleSavePreferences}
            onClearEphemeral={() => {
              setSnapshot((prev) => ({ ...prev, ephemeralSummaries: [] }));
              showToast('Ephemeral summaries cleared');
            }}
            onResetMemory={() => setAgentConfirm({ kind: 'reset_memory' })}
          />
        )}

        {section === 'audit' && (
          <AuditLogView logs={snapshot.auditLogs} onUndoEntry={handleUndoAudit} />
        )}
      </div>

      {/* Mobile Inbox Detail Overlay */}
      {section === 'inbox' && selectedThread && mobileDetailOpen && (
        <div className="fixed inset-0 z-30 lg:hidden bg-white flex flex-col">
          <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="text-sm font-medium text-blue-600"
            >
              ← Back to queue
            </button>
            <MailOpen className="w-4 h-4 text-slate-400" />
          </div>
          <div className="flex-1 min-h-0 overflow-hidden">
            <ThreadDetailPane
              thread={selectedThread}
              userEmail={userEmail}
              onRequestMutation={(mut) => {
                setMutationError(null);
                setPendingMutation(mut);
              }}
              onChangeBucket={handleChangeBucket}
            />
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Gmail Triage mutations */}
      <ConfirmMutationModal
        mutation={pendingMutation}
        isExecuting={isMutating}
        error={mutationError}
        onCancel={() => {
          if (!isMutating) {
            setPendingMutation(null);
            setMutationError(null);
          }
        }}
        onConfirm={handleConfirmInboxMutation}
      />

      {/* Explicit Confirmation Modal for Agent Proposals / Noise Vault / Memory Reset */}
      {agentConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-lg max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                {agentConfirm.kind === 'proposal'
                  ? 'Confirm Agent Action?'
                  : agentConfirm.kind === 'vault_batch'
                    ? `${agentConfirm.action === 'trash' ? 'Trash' : 'Archive'} ${agentConfirm.items.length} quarantined item(s)?`
                    : 'Reset personal memory?'}
              </h3>
              <button
                type="button"
                onClick={() => setAgentConfirm(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-5 text-sm text-slate-600 space-y-2">
              {agentConfirm.kind === 'proposal' && (
                <>
                  <p className="font-semibold text-slate-900">
                    {agentConfirm.proposal.title}
                  </p>
                  <p>{agentConfirm.proposal.rationale}</p>
                </>
              )}
              {agentConfirm.kind === 'vault_batch' && (
                <ul className="space-y-1 text-xs text-slate-800">
                  {agentConfirm.items.map((item) => (
                    <li key={item.id} className="truncate">
                      · {item.subject}
                    </li>
                  ))}
                </ul>
              )}
              {agentConfirm.kind === 'reset_memory' && (
                <p>
                  This restores default VIP senders, quiet hours, tone rules, and
                  clears all ephemeral thread summaries.
                </p>
              )}
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setAgentConfirm(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteAgentConfirm}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle status toast */}
      {toastNotice && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg"
        >
          {toastNotice}
        </div>
      )}
    </div>
  );
};
