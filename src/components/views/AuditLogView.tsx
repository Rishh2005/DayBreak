import React from 'react';
import { Undo2 } from 'lucide-react';
import type { AuditLogEntry } from '../../types/agent';

interface AuditLogViewProps {
  logs: AuditLogEntry[];
  onUndoEntry: (entry: AuditLogEntry) => void;
}

const STATUS_STYLE: Record<AuditLogEntry['status'], string> = {
  completed: 'text-emerald-700',
  simulated: 'text-blue-700',
  blocked: 'text-red-700',
  undone: 'text-slate-500',
  failed: 'text-red-700',
};

export const AuditLogView: React.FC<AuditLogViewProps> = ({
  logs,
  onUndoEntry,
}) => {
  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Immutable Audit Log
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Append-only history of briefings, watcher digests, blocked unconfirmed
            mutations, approvals, replies, and reversible actions.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {logs.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No audit entries logged yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                    <th className="py-3 px-4">Action &amp; Actor</th>
                    <th className="py-3 px-4 whitespace-nowrap">Tier</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4">Idempotency Key</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">
                      Undo
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {logs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap align-top">
                        {new Date(entry.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <p className="font-semibold text-slate-900 text-sm">
                          {entry.actionType.replace(/_/g, ' ')}
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          Actor: {entry.actor}
                          {entry.targetId ? ` · Target: ${entry.targetId}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap align-top">
                        {entry.tier}
                      </td>
                      <td
                        className={`py-3 px-4 font-semibold capitalize whitespace-nowrap align-top ${
                          STATUS_STYLE[entry.status]
                        }`}
                      >
                        {entry.status}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 max-w-[200px] truncate align-top">
                        {entry.idempotencyKey || '—'}
                      </td>
                      <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                        {entry.undoAvailable && entry.status !== 'undone' ? (
                          <button
                            type="button"
                            onClick={() => onUndoEntry(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
