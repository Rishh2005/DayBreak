import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  LogOut,
  MailOpen,
  Menu,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  BucketFilter,
  ClearedRecord,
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
import { ConfirmMutationModal } from './ConfirmMutationModal';
import { ThreadDetailPane } from './ThreadDetailPane';

interface TriageDashboardProps {
  user: User;
  accessToken: string;
  onAuthExpired: (notice: string) => void;
  onSignOut: () => void;
}

const OVERRIDES_STORAGE_KEY = 'daybreak_bucket_overrides_v1';
const CLEARED_STORAGE_KEY = 'daybreak_cleared_today_v1';

const BUCKET_META: Record<
  TriageBucket,
  { label: string; description: string; accentText: string }
> = {
  action_needed: {
    label: 'Action Needed',
    description: 'Direct threads awaiting your response',
    accentText: 'text-red-700',
  },
  waiting_on_reply: {
    label: 'Waiting on Reply',
    description: 'Threads where you sent the last message',
    accentText: 'text-amber-700',
  },
  fyi_newsletter: {
    label: 'FYI Newsletters',
    description: 'Digests and subscriptions ready to clear',
    accentText: 'text-slate-600',
  },
};

function loadSavedOverrides(): Record<string, TriageBucket> {
  try {
    const raw = localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, TriageBucket>;
  } catch {
    return {};
  }
}

function loadTodayCleared(): ClearedRecord[] {
  try {
    const raw = localStorage.getItem(CLEARED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { date: string; items: ClearedRecord[] };
    const todayKey = new Date().toISOString().slice(0, 10);
    if (parsed.date !== todayKey) return [];
    return parsed.items ?? [];
  } catch {
    return [];
  }
}

function saveTodayCleared(items: ClearedRecord[]) {
  try {
    const todayKey = new Date().toISOString().slice(0, 10);
    localStorage.setItem(
      CLEARED_STORAGE_KEY,
      JSON.stringify({ date: todayKey, items: items.slice(0, 100) })
    );
  } catch {
    // Ignore storage errors
  }
}

export const TriageDashboard: React.FC<TriageDashboardProps> = ({
  user,
  accessToken,
  onAuthExpired,
  onSignOut,
}) => {
  const [userEmail, setUserEmail] = useState<string>(user.email || '');
  const [lookbackDays, setLookbackDays] = useState<LookbackDays>(14);
  const [activeFilter, setActiveFilter] = useState<BucketFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [threads, setThreads] = useState<TriagedThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [overrides, setOverrides] = useState<Record<string, TriageBucket>>(
    loadSavedOverrides
  );
  const [clearedToday, setClearedToday] =
    useState<ClearedRecord[]>(loadTodayCleared);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [pendingMutation, setPendingMutation] =
    useState<PendingMutation | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const loadInbox = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (mode === 'initial') {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setFetchError(null);

      try {
        const profile = await fetchGmailProfile(accessToken);
        const resolvedEmail = profile.emailAddress || user.email || '';
        setUserEmail(resolvedEmail);

        const data = await fetchTriagedThreads(
          accessToken,
          resolvedEmail,
          lookbackDays,
          overrides
        );
        setThreads(data);
        setLastSyncedAt(new Date());

        setSelectedThreadId((prevId) => {
          if (prevId && data.some((t) => t.id === prevId)) {
            return prevId;
          }
          return data[0]?.id ?? null;
        });
      } catch (err) {
        if (err instanceof AuthExpiredError) {
          onAuthExpired(err.message);
          return;
        }
        setFetchError(
          err instanceof Error
            ? err.message
            : 'Could not load Gmail threads. Please try again.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [accessToken, lookbackDays, overrides, user.email, onAuthExpired]
  );

  useEffect(() => {
    loadInbox('initial');
  }, [lookbackDays]);

  // Keep overrides synced locally
  const handleChangeBucket = (threadId: string, newBucket: TriageBucket) => {
    setOverrides((prev) => {
      const next = { ...prev, [threadId]: newBucket };
      try {
        localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              bucket: newBucket,
              isOverridden: newBucket !== t.autoBucket,
              triageReason:
                newBucket !== t.autoBucket
                  ? 'Moved manually'
                  : t.triageReason,
            }
          : t
      )
    );
  };

  // Bucket groups
  const actionThreads = useMemo(
    () =>
      threads
        .filter((t) => t.bucket === 'action_needed')
        .sort((a, b) => b.priorityScore - a.priorityScore || b.lastActivityMs - a.lastActivityMs),
    [threads]
  );

  const waitingThreads = useMemo(
    () =>
      threads
        .filter((t) => t.bucket === 'waiting_on_reply')
        .sort((a, b) => b.waitDurationMs - a.waitDurationMs),
    [threads]
  );

  const fyiThreads = useMemo(
    () =>
      threads
        .filter((t) => t.bucket === 'fyi_newsletter')
        .sort((a, b) => b.lastActivityMs - a.lastActivityMs),
    [threads]
  );

  // Search filtering
  const matchesSearch = useCallback(
    (t: TriagedThread) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.participantsSummary.toLowerCase().includes(q) ||
        t.snippet.toLowerCase().includes(q) ||
        t.latestMessage.from.email.toLowerCase().includes(q)
      );
    },
    [searchQuery]
  );

  const filteredAction = useMemo(
    () => actionThreads.filter(matchesSearch),
    [actionThreads, matchesSearch]
  );
  const filteredWaiting = useMemo(
    () => waitingThreads.filter(matchesSearch),
    [waitingThreads, matchesSearch]
  );
  const filteredFyi = useMemo(
    () => fyiThreads.filter(matchesSearch),
    [fyiThreads, matchesSearch]
  );

  const visibleThreads = useMemo(() => {
    if (activeFilter === 'action_needed') return filteredAction;
    if (activeFilter === 'waiting_on_reply') return filteredWaiting;
    if (activeFilter === 'fyi_newsletter') return filteredFyi;
    if (activeFilter === 'all') {
      return [...filteredAction, ...filteredWaiting, ...filteredFyi];
    }
    return [];
  }, [activeFilter, filteredAction, filteredWaiting, filteredFyi]);

  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );

  const toggleCheck = (threadId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) {
        next.delete(threadId);
      } else {
        next.add(threadId);
      }
      return next;
    });
  };

  const recordCleared = (
    affectedIds: string[],
    action: ClearedRecord['action']
  ) => {
    const now = Date.now();
    const newRecords: ClearedRecord[] = affectedIds
      .map((id) => threads.find((t) => t.id === id))
      .filter((t): t is TriagedThread => Boolean(t))
      .map((t) => ({
        id: `${t.id}_${now}`,
        subject: t.subject,
        sender: t.participantsSummary,
        bucket: t.bucket,
        action,
        clearedAtMs: now,
      }));

    if (newRecords.length === 0) return;
    setClearedToday((prev) => {
      const updated = [...newRecords, ...prev];
      saveTodayCleared(updated);
      return updated;
    });
  };

  const handleConfirmMutation = async () => {
    if (!pendingMutation) return;
    setIsMutating(true);
    setMutationError(null);

    try {
      if (pendingMutation.kind === 'archive') {
        await archiveThreads(accessToken, pendingMutation.threadIds);
        recordCleared(pendingMutation.threadIds, 'archived');
        const removedSet = new Set(pendingMutation.threadIds);
        setThreads((prev) => prev.filter((t) => !removedSet.has(t.id)));
        setCheckedIds((prev) => {
          const next = new Set(prev);
          pendingMutation.threadIds.forEach((id) => next.delete(id));
          return next;
        });
        if (selectedThreadId && removedSet.has(selectedThreadId)) {
          const remaining = visibleThreads.filter(
            (t) => !removedSet.has(t.id)
          );
          setSelectedThreadId(remaining[0]?.id ?? null);
        }
      } else if (pendingMutation.kind === 'mark_read') {
        await setThreadsReadState(
          accessToken,
          pendingMutation.threadIds,
          pendingMutation.markAsRead
        );
        const targetSet = new Set(pendingMutation.threadIds);
        setThreads((prev) =>
          prev.map((t) =>
            targetSet.has(t.id)
              ? {
                  ...t,
                  isUnread: !pendingMutation.markAsRead,
                  messages: t.messages.map((m) => ({
                    ...m,
                    isUnread: !pendingMutation.markAsRead,
                  })),
                }
              : t
          )
        );
        setCheckedIds((prev) => {
          const next = new Set(prev);
          pendingMutation.threadIds.forEach((id) => next.delete(id));
          return next;
        });
      } else if (pendingMutation.kind === 'trash') {
        await trashThreads(accessToken, pendingMutation.threadIds);
        recordCleared(pendingMutation.threadIds, 'trashed');
        const removedSet = new Set(pendingMutation.threadIds);
        setThreads((prev) => prev.filter((t) => !removedSet.has(t.id)));
        setCheckedIds((prev) => {
          const next = new Set(prev);
          pendingMutation.threadIds.forEach((id) => next.delete(id));
          return next;
        });
        if (selectedThreadId && removedSet.has(selectedThreadId)) {
          const remaining = visibleThreads.filter(
            (t) => !removedSet.has(t.id)
          );
          setSelectedThreadId(remaining[0]?.id ?? null);
        }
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
          recordCleared([pendingMutation.threadId], 'replied');
        }

        await loadInbox('refresh');
      }

      setPendingMutation(null);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        setPendingMutation(null);
        onAuthExpired(err.message);
        return;
      }
      setMutationError(
        err instanceof Error
          ? err.message
          : 'Failed to apply change in Gmail. Please try again.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRequestClearAllFyi = () => {
    if (fyiThreads.length === 0) return;
    setPendingMutation({
      kind: 'archive',
      threadIds: fyiThreads.map((t) => t.id),
      subjects: fyiThreads.map((t) => t.subject),
    });
  };

  const handleRequestBatchArchive = () => {
    const selected = threads.filter((t) => checkedIds.has(t.id));
    if (selected.length === 0) return;
    setPendingMutation({
      kind: 'archive',
      threadIds: selected.map((t) => t.id),
      subjects: selected.map((t) => t.subject),
    });
  };

  const handleRequestBatchMarkRead = () => {
    const selected = threads.filter((t) => checkedIds.has(t.id));
    if (selected.length === 0) return;
    setPendingMutation({
      kind: 'mark_read',
      threadIds: selected.map((t) => t.id),
      subjects: selected.map((t) => t.subject),
      markAsRead: true,
    });
  };

  const actionUnreadCount = useMemo(
    () => actionThreads.filter((t) => t.isUnread).length,
    [actionThreads]
  );

  const overdueWaitingCount = useMemo(
    () =>
      waitingThreads.filter((t) => t.waitDurationMs >= 48 * 60 * 60 * 1000)
        .length,
    [waitingThreads]
  );

  const fyiUnreadCount = useMemo(
    () => fyiThreads.filter((t) => t.isUnread).length,
    [fyiThreads]
  );

  const currentViewTitle =
    activeFilter === 'all'
      ? 'All Triaged'
      : activeFilter === 'cleared'
        ? 'Cleared Today'
        : BUCKET_META[activeFilter].label;

  const renderThreadRow = (thread: TriagedThread) => {
    const isSelected = selectedThreadId === thread.id;
    const isChecked = checkedIds.has(thread.id);

    return (
      <div
        key={thread.id}
        className={`group relative flex items-start gap-3 px-4 py-3.5 border-b border-slate-200 transition-colors cursor-pointer ${
          isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
        }`}
        onClick={() => {
          setSelectedThreadId(thread.id);
          setMobileDetailOpen(true);
        }}
      >
        <div
          className="pt-0.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => toggleCheck(thread.id)}
            aria-label={`Select ${thread.subject}`}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`text-sm truncate ${
                  thread.isUnread
                    ? 'font-semibold text-slate-900'
                    : 'font-medium text-slate-700'
                }`}
              >
                {thread.participantsSummary}
              </span>
              {thread.isUnread && (
                <span className="text-xs font-semibold text-blue-600 shrink-0">
                  Unread
                </span>
              )}
            </div>

            <span className="font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap shrink-0">
              {thread.bucket === 'waiting_on_reply'
                ? `Wait ${formatWaitDuration(thread.waitDurationMs)}`
                : formatRelativeAge(thread.lastActivityMs)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p
              className={`text-sm truncate ${
                thread.isUnread
                  ? 'font-semibold text-slate-900'
                  : 'font-normal text-slate-800'
              }`}
            >
              {thread.subject}
            </p>
            {thread.messages.length > 1 && (
              <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                {thread.messages.length}
              </span>
            )}
          </div>

          <p className="text-xs text-slate-500 truncate">{thread.snippet}</p>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-xs text-slate-500 truncate">
              <span className={`font-medium ${BUCKET_META[thread.bucket].accentText}`}>
                {BUCKET_META[thread.bucket].label}
              </span>
              <span aria-hidden="true"> · </span>
              <span>{thread.triageReason}</span>
            </span>

            {thread.isInInbox && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPendingMutation({
                    kind: 'archive',
                    threadIds: [thread.id],
                    subjects: [thread.subject],
                  });
                }}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 px-2 py-0.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-opacity whitespace-nowrap shrink-0"
                title="Archive thread"
              >
                Archive
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const sidebarContent = (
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

      <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
        <div className="space-y-1">
          <p className="px-3 pb-1.5 text-xs font-medium text-slate-500">
            Morning Triage
          </p>

          <button
            type="button"
            onClick={() => {
              setActiveFilter('all');
              setMobileNavOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors ${
              activeFilter === 'all'
                ? 'bg-slate-100 text-slate-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Layers className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">All Triaged</span>
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-500">
              {threads.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveFilter('action_needed');
              setMobileNavOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors ${
              activeFilter === 'action_needed'
                ? 'bg-slate-100 text-slate-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Inbox className="w-4 h-4 text-red-600 shrink-0" />
              <span className="truncate">Action Needed</span>
            </span>
            <span className="font-mono tabular-nums text-xs text-red-700 font-semibold">
              {actionThreads.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveFilter('waiting_on_reply');
              setMobileNavOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors ${
              activeFilter === 'waiting_on_reply'
                ? 'bg-slate-100 text-slate-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="truncate">Waiting on Reply</span>
            </span>
            <span className="font-mono tabular-nums text-xs text-amber-700 font-semibold">
              {waitingThreads.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveFilter('fyi_newsletter');
              setMobileNavOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors ${
              activeFilter === 'fyi_newsletter'
                ? 'bg-slate-100 text-slate-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <MailOpen className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">FYI Newsletters</span>
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-500">
              {fyiThreads.length}
            </span>
          </button>
        </div>

        <div className="space-y-1 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={() => {
              setActiveFilter('cleared');
              setMobileNavOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors ${
              activeFilter === 'cleared'
                ? 'bg-slate-100 text-slate-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50 font-medium'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">Cleared Today</span>
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-500">
              {clearedToday.length}
            </span>
          </button>
        </div>

        {/* Lookback window selector */}
        <div className="px-3 pt-3 border-t border-slate-200 space-y-2">
          <p className="text-xs font-medium text-slate-500">Thread Lookback</p>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {([7, 14, 30] as LookbackDays[]).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setLookbackDays(days)}
                className={`py-1.5 text-xs font-mono tabular-nums font-medium rounded-md transition-colors ${
                  lookbackDays === days
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-900 truncate">
            {user.displayName || 'Connected Gmail'}
          </p>
          <p className="text-xs text-slate-500 truncate">{userEmail}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full flex bg-slate-50 text-slate-900 overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top Workspace Bar */}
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
                Morning Triage
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentViewTitle}
              </h1>
              {lastSyncedAt && (
                <span className="hidden xl:inline text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap ml-2">
                  · Synced{' '}
                  {lastSyncedAt.toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative hidden md:block w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search sender or subject…"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
              />
            </div>

            <button
              type="button"
              onClick={() => loadInbox('refresh')}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>

            {fyiThreads.length > 0 && (
              <button
                type="button"
                onClick={handleRequestClearAllFyi}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Clear All FYI ({fyiThreads.length})</span>
              </button>
            )}
          </div>
        </header>

        {/* 3-Column Triage Summary Strip */}
        <div className="bg-white border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveFilter('action_needed')}
            className={`px-5 py-3 text-left transition-colors ${
              activeFilter === 'action_needed'
                ? 'bg-red-50/50'
                : 'hover:bg-slate-50'
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-red-700">
                Action Needed
              </span>
              <span className="font-mono tabular-nums text-lg font-bold text-slate-900">
                {actionThreads.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              <span className="font-mono tabular-nums">{actionUnreadCount} unread</span>
              <span aria-hidden="true"> · </span>
              <span>{BUCKET_META.action_needed.description}</span>
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('waiting_on_reply')}
            className={`px-5 py-3 text-left transition-colors ${
              activeFilter === 'waiting_on_reply'
                ? 'bg-amber-50/50'
                : 'hover:bg-slate-50'
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-amber-700">
                Waiting on Reply
              </span>
              <span className="font-mono tabular-nums text-lg font-bold text-slate-900">
                {waitingThreads.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              <span className="font-mono tabular-nums">
                {overdueWaitingCount} waiting &gt;2d
              </span>
              <span aria-hidden="true"> · </span>
              <span>{BUCKET_META.waiting_on_reply.description}</span>
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('fyi_newsletter')}
            className={`px-5 py-3 text-left transition-colors ${
              activeFilter === 'fyi_newsletter'
                ? 'bg-slate-100/70'
                : 'hover:bg-slate-50'
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                FYI Newsletters
              </span>
              <span className="font-mono tabular-nums text-lg font-bold text-slate-900">
                {fyiThreads.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              <span className="font-mono tabular-nums">{fyiUnreadCount} unread</span>
              <span aria-hidden="true"> · </span>
              <span>{BUCKET_META.fyi_newsletter.description}</span>
            </p>
          </button>
        </div>

        {/* Main Split Viewport */}
        {activeFilter === 'cleared' ? (
          <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
            <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Cleared Today
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Threads archived, replied to, or trashed from this dashboard today
                  </p>
                </div>
                <span className="font-mono tabular-nums text-xs font-semibold text-slate-600">
                  {clearedToday.length} total
                </span>
              </div>

              {clearedToday.length === 0 ? (
                <div className="p-12 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    No threads cleared yet today
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Archive newsletters or send follow-up replies to track your
                    morning progress here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {clearedToday.map((item) => (
                    <div
                      key={item.id}
                      className="px-6 py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {item.subject}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {item.sender} · {BUCKET_META[item.bucket].label} ·{' '}
                          <span className="capitalize">{item.action}</span>
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap shrink-0">
                        {new Date(item.clearedAtMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Left List Pane */}
            <div className="w-full lg:w-[420px] xl:w-[460px] shrink-0 border-r border-slate-200 bg-white flex flex-col min-h-0">
              {/* Mobile Search */}
              <div className="p-3 border-b border-slate-200 md:hidden">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search sender or subject…"
                    className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
                  />
                </div>
              </div>

              {/* Multi-select Batch Action Bar */}
              {checkedIds.size > 0 && (
                <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-2 shrink-0">
                  <span className="font-mono tabular-nums text-xs font-semibold text-blue-900">
                    {checkedIds.size} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRequestBatchMarkRead}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      Mark Read
                    </button>
                    <button
                      type="button"
                      onClick={handleRequestBatchArchive}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 whitespace-nowrap"
                    >
                      Archive
                    </button>
                    <button
                      type="button"
                      onClick={() => setCheckedIds(new Set())}
                      className="p-1 text-slate-500 hover:text-slate-800"
                      aria-label="Clear selection"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Thread List Body */}
              <div className="flex-1 overflow-y-auto">
                {fetchError && (
                  <div className="m-4 p-4 rounded-lg border border-red-200 bg-red-50 text-red-900 space-y-2">
                    <p className="text-xs font-semibold">
                      Could not load Gmail threads
                    </p>
                    <p className="text-xs text-red-800">{fetchError}</p>
                    <button
                      type="button"
                      onClick={() => loadInbox('initial')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {isLoading ? (
                  <div className="divide-y divide-slate-200">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div key={i} className="px-4 py-3.5 space-y-2 animate-pulse">
                        <div className="flex justify-between gap-4">
                          <div className="h-3.5 w-32 bg-slate-200 rounded" />
                          <div className="h-3 w-12 bg-slate-200 rounded" />
                        </div>
                        <div className="h-3.5 w-3/4 bg-slate-200 rounded" />
                        <div className="h-3 w-5/6 bg-slate-100 rounded" />
                      </div>
                    ))}
                  </div>
                ) : visibleThreads.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <div className="w-10 h-10 mx-auto rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {searchQuery.trim()
                          ? 'No matching threads'
                          : 'Nothing left in this group'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                        {searchQuery.trim()
                          ? 'Try clearing your search filter or expanding the lookback window.'
                          : `No recent threads matched ${currentViewTitle} in the last ${lookbackDays} days.`}
                      </p>
                    </div>
                    {searchQuery.trim() ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        Clear search
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => loadInbox('refresh')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        Check for new mail
                      </button>
                    )}
                  </div>
                ) : activeFilter === 'all' ? (
                  <div>
                    {filteredAction.length > 0 && (
                      <div>
                        <div className="sticky top-0 z-10 px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-semibold text-red-700">
                            Action Needed
                          </span>
                          <span className="font-mono tabular-nums text-xs text-slate-500">
                            {filteredAction.length}
                          </span>
                        </div>
                        {filteredAction.map(renderThreadRow)}
                      </div>
                    )}

                    {filteredWaiting.length > 0 && (
                      <div>
                        <div className="sticky top-0 z-10 px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-semibold text-amber-700">
                            Waiting on Reply
                          </span>
                          <span className="font-mono tabular-nums text-xs text-slate-500">
                            {filteredWaiting.length}
                          </span>
                        </div>
                        {filteredWaiting.map(renderThreadRow)}
                      </div>
                    )}

                    {filteredFyi.length > 0 && (
                      <div>
                        <div className="sticky top-0 z-10 px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">
                            FYI Newsletters
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={handleRequestClearAllFyi}
                              className="text-xs font-medium text-blue-600 hover:text-blue-800"
                            >
                              Archive all
                            </button>
                            <span className="font-mono tabular-nums text-xs text-slate-500">
                              {filteredFyi.length}
                            </span>
                          </div>
                        </div>
                        {filteredFyi.map(renderThreadRow)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div>{visibleThreads.map(renderThreadRow)}</div>
                )}
              </div>
            </div>

            {/* Right Reading & Follow-Up Pane */}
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
        )}
      </div>

      {/* Mobile Thread Drawer when a thread is opened on narrow viewports */}
      {selectedThread && mobileDetailOpen && activeFilter !== 'cleared' && (
        <div className="fixed inset-0 z-30 lg:hidden bg-white flex flex-col">
          <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="text-sm font-medium text-blue-600"
            >
              ← Back to queue
            </button>
            <span className="text-xs text-slate-500 font-medium">
              {BUCKET_META[selectedThread.bucket].label}
            </span>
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

      {/* Explicit Confirmation Dialog for all Gmail writes/deletes */}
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
        onConfirm={handleConfirmMutation}
      />
    </div>
  );
};
