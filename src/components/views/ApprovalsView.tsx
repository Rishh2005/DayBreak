import React from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import type { ActionProposal } from '../../types/agent';

interface ApprovalsViewProps {
  proposals: ActionProposal[];
  onApproveProposal: (proposal: ActionProposal) => void;
  onRejectProposal: (proposal: ActionProposal) => void;
}

const TIER_LABELS: Record<ActionProposal['tier'], { label: string; cls: string }> = {
  read_digest: { label: 'Read / Digest · Auto', cls: 'text-slate-600' },
  draft_stage: { label: 'Draft / Stage · Safe', cls: 'text-blue-700' },
  mutate_send_delete: {
    label: 'Mutate / Send / Delete · Confirmation Required',
    cls: 'text-amber-800',
  },
};

const ACTION_TYPE_LABELS: Record<ActionProposal['actionType'], string> = {
  draft_reply: 'Draft Reply',
  propose_meeting_slots: 'Propose Meeting Slots',
  create_calendar_hold: 'Create Calendar Hold',
  snooze_thread: 'Snooze Thread',
  quarantine_batch: 'Quarantine Batch',
  create_task: 'Create Task',
};

export const ApprovalsView: React.FC<ApprovalsViewProps> = ({
  proposals,
  onApproveProposal,
  onRejectProposal,
}) => {
  const pending = proposals.filter((p) => p.status === 'pending');
  const resolved = proposals.filter((p) => p.status !== 'pending');

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Approval Queue &amp; Draft-First Actions
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Structured action cards staged by Daybreak Agent. Mutating, sending,
            or deleting actions always require explicit human confirmation and
            record an immutable audit entry.
          </p>
        </div>

        {/* Permission Tier Guide */}
        <div className="grid grid-cols-1 md:grid-cols-3 bg-white border border-slate-200 rounded-xl divide-y md:divide-y-0 md:divide-x divide-slate-200 text-xs">
          <div className="p-4 space-y-1">
            <p className="font-semibold text-slate-900">1. Read / Digest</p>
            <p className="text-slate-500">
              Runs automatically for briefings, triage scoring, and watcher digests.
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="font-semibold text-blue-700">2. Draft / Stage</p>
            <p className="text-slate-500">
              Auto-stages replies, meeting slots, and task drafts with zero external mutation.
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="font-semibold text-amber-800">3. Mutate / Send / Delete</p>
            <p className="text-slate-500">
              Always gated by confirmation modal, idempotency key, and audit/undo history.
            </p>
          </div>
        </div>

        {/* Pending Queue */}
        <section className="space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Pending Review ({pending.length})
          </h3>

          {pending.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No pending proposals left to review.
            </div>
          ) : (
            <div className="space-y-3">
              {pending.map((prop) => {
                const tierInfo = TIER_LABELS[prop.tier];
                return (
                  <div
                    key={prop.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-5"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">
                          {ACTION_TYPE_LABELS[prop.actionType]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-medium ${tierInfo.cls}`}>
                          {tierInfo.label}
                        </span>
                      </div>

                      <h4 className="font-display text-base font-semibold text-slate-900">
                        {prop.title}
                      </h4>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {prop.rationale}
                      </p>

                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-700 space-y-1 font-mono">
                        {Object.entries(prop.payload).map(([k, v]) => (
                          <div key={k} className="break-words">
                            <span className="text-slate-500">{k}:</span>{' '}
                            <span>
                              {Array.isArray(v) ? v.join(', ') : String(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex lg:flex-col items-stretch gap-2 shrink-0 lg:w-44">
                      <button
                        type="button"
                        onClick={() => onApproveProposal(prop)}
                        className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg transition-colors whitespace-nowrap ${
                          prop.tier === 'mutate_send_delete'
                            ? 'bg-amber-600 hover:bg-amber-700'
                            : 'bg-blue-600 hover:bg-blue-700'
                        }`}
                      >
                        {prop.tier === 'mutate_send_delete' ? (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {prop.tier === 'mutate_send_delete'
                            ? 'Review & Confirm'
                            : 'Stage / Approve'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRejectProposal(prop)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Resolved Proposals */}
        {resolved.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            <div className="px-5 py-3.5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Resolved ({resolved.length})
              </h3>
            </div>
            {resolved.map((prop) => (
              <div
                key={prop.id}
                className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 truncate">
                    {prop.title}
                  </p>
                  <p className="text-xs text-slate-500">
                    {ACTION_TYPE_LABELS[prop.actionType]} ·{' '}
                    <span className="capitalize">{prop.status}</span>
                  </p>
                </div>
                <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                  {prop.resolvedAt
                    ? new Date(prop.resolvedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                </span>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
};
