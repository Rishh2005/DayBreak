import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckSquare,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { AgentSection, AgentSnapshot } from '../../types/agent';

interface BriefingViewProps {
  snapshot: AgentSnapshot;
  actionCount: number;
  waitingCount: number;
  fyiCount: number;
  isGenerating: boolean;
  onGenerateBriefing: () => void;
  onNavigate: (section: AgentSection) => void;
}

function formatTimeRange(startIso: string, endIso: string): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${fmt.format(new Date(startIso))} – ${fmt.format(new Date(endIso))}`;
}

export const BriefingView: React.FC<BriefingViewProps> = ({
  snapshot,
  actionCount,
  waitingCount,
  fyiCount,
  isGenerating,
  onGenerateBriefing,
  onNavigate,
}) => {
  const conflictCount = snapshot.events.filter((e) => e.isConflict).length;
  const pendingApprovals = snapshot.proposals.filter(
    (p) => p.status === 'pending'
  ).length;
  const openTasks = snapshot.tasks.filter((t) => t.status !== 'done').length;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Briefing Hero Narrative */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-blue-600">
                Morning Briefing
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {snapshot.dryRun ? 'Dry-Run Simulation' : 'Live Gmail Mode'}
              </span>
              {snapshot.briefingGeneratedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Updated{' '}
                    {new Date(snapshot.briefingGeneratedAt).toLocaleTimeString(
                      [],
                      { hour: '2-digit', minute: '2-digit' }
                    )}
                  </span>
                </>
              )}
            </div>
            <h2
              className="font-display text-2xl font-bold tracking-tight text-slate-900"
              style={{ textWrap: 'balance' }}
            >
              Today&apos;s operating plan at a glance
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {snapshot.briefingNarrative}
            </p>
          </div>

          <button
            type="button"
            onClick={onGenerateBriefing}
            disabled={isGenerating}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`}
            />
            <span>{isGenerating ? 'Generating…' : 'Generate Briefing'}</span>
          </button>
        </section>

        {/* 4-Column Metric Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <button
            type="button"
            onClick={() => onNavigate('inbox')}
            className="p-5 text-left hover:bg-slate-50 transition-colors"
          >
            <p className="text-xs font-medium text-slate-500">
              Action Needed / Waiting
            </p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
              {actionCount} / {waitingCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {fyiCount} FYI newsletters queued
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('vault')}
            className="p-5 text-left hover:bg-slate-50 transition-colors"
          >
            <p className="text-xs font-medium text-slate-500">
              Noise Vault Quarantined
            </p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
              {snapshot.quarantineItems.filter((q) => q.isInInbox).length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Promos, outreach &amp; receipts
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('timeline')}
            className="p-5 text-left hover:bg-slate-50 transition-colors"
          >
            <p className="text-xs font-medium text-slate-500">
              Open Tasks &amp; Focus
            </p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
              {openTasks}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {snapshot.focusBlocks.length} free focus blocks
              {conflictCount > 0 ? ` · ${conflictCount} overlap` : ''}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="p-5 text-left hover:bg-slate-50 transition-colors"
          >
            <p className="text-xs font-medium text-slate-500">
              Pending Approvals
            </p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
              {pendingApprovals}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Human confirmation enforced
            </p>
          </button>
        </section>

        {/* Main 2-Column Briefing Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Top 3 Priorities + Conflicts + Focus Blocks */}
          <div className="lg:col-span-7 space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Top 3 Priorities Today
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ranked from VIP threads, open tasks, and calendar deadlines
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('timeline')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0"
                >
                  <span>View timeline</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {snapshot.topPriorities.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">
                  No priorities yet. Generate a briefing to synthesize today&apos;s plan.
                </div>
              ) : (
                snapshot.topPriorities.map((pri, idx) => (
                  <div
                    key={pri.id}
                    className="px-6 py-4 flex items-start gap-4"
                  >
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-400 pt-0.5 w-6 shrink-0">
                      0{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">
                        {pri.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {pri.source}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* Schedule Conflicts & Free Focus Windows */}
            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Schedule Health &amp; Focus Windows
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Computed against quiet hours ({snapshot.preferences.quietHoursStart}–{snapshot.preferences.quietHoursEnd})
                </p>
              </div>

              {conflictCount > 0 && (
                <div className="px-6 py-4 bg-amber-50/70 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-sm text-amber-950">
                    <p className="font-semibold">
                      Overlapping meetings detected ({conflictCount} events)
                    </p>
                    <p className="text-xs text-amber-900/80 mt-0.5">
                      {snapshot.events
                        .filter((e) => e.isConflict)
                        .map((e) => e.title)
                        .join(' vs. ')}
                    </p>
                  </div>
                </div>
              )}

              <div className="px-6 py-4 space-y-2.5">
                {snapshot.focusBlocks.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No open focus windows of 45+ minutes found today.
                  </p>
                ) : (
                  snapshot.focusBlocks.map((block, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-4 text-sm"
                    >
                      <span className="flex items-center gap-2 text-slate-800">
                        <CalendarClock className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="font-mono tabular-nums">
                          {formatTimeRange(block.startIso, block.endIso)}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-xs text-slate-500">
                        {block.durationMinutes} min open
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Right: Watcher Digest Citations + Approval Snapshot */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Morning Delta Digest
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Deduplicated updates with source citations
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('watchers')}
                  className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0"
                >
                  Manage
                </button>
              </div>

              {snapshot.digestItems.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">
                  Run a watcher digest to pull ranked updates.
                </div>
              ) : (
                snapshot.digestItems.slice(0, 4).map((item) => (
                  <div key={item.id} className="px-6 py-4 space-y-1.5">
                    <p className="text-sm font-semibold text-slate-900 leading-snug">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {item.summary}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                      <a
                        href={item.citationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline truncate"
                      >
                        <span>{item.citationLabel}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <span className="font-mono tabular-nums shrink-0">
                        Rank {item.relevanceScore}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Staged Actions
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('approvals')}
                  className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0"
                >
                  Review queue
                </button>
              </div>
              {snapshot.proposals
                .filter((p) => p.status === 'pending')
                .slice(0, 3)
                .map((prop) => (
                  <div
                    key={prop.id}
                    className="px-6 py-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {prop.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {prop.tier === 'mutate_send_delete'
                          ? 'Confirmation required'
                          : 'Draft / Stage (auto-safe)'}
                      </p>
                    </div>
                    {prop.tier === 'mutate_send_delete' ? (
                      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <CheckSquare className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                  </div>
                ))}
              {pendingApprovals === 0 && (
                <div className="p-6 text-sm text-slate-500">
                  All proposed actions have been reviewed.
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
