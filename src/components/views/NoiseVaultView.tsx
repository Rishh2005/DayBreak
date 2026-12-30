import React, { useState } from 'react';
import { Archive, ExternalLink, ShieldCheck, Trash2 } from 'lucide-react';
import type { QuarantineItem } from '../../types/agent';

interface NoiseVaultViewProps {
  items: QuarantineItem[];
  onRequestBatchAction: (
    action: 'archive' | 'trash',
    items: QuarantineItem[]
  ) => void;
  onPromoteToInbox: (item: QuarantineItem) => void;
}

const CATEGORY_LABEL: Record<QuarantineItem['category'], string> = {
  promo: 'Promotion',
  cold_outreach: 'Cold Outreach',
  receipt: 'Receipt / Invoice',
  spam: 'Spam Signal',
};

export const NoiseVaultView: React.FC<NoiseVaultViewProps> = ({
  items,
  onRequestBatchAction,
  onPromoteToInbox,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const activeItems = items.filter((i) => i.isInInbox);
  const selectedItems = activeItems.filter((i) => selectedIds.has(i.id));

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === activeItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(activeItems.map((i) => i.id)));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Noise &amp; Quarantine Vault
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Low-value promos, cold outreach, and receipts scored via sender
              reputation, List-Unsubscribe headers, and intent. Trash and
              archive actions always require confirmation.
            </p>
          </div>

          {activeItems.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const targets =
                    selectedItems.length > 0 ? selectedItems : activeItems;
                  onRequestBatchAction('archive', targets);
                  setSelectedIds(new Set());
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>
                  {selectedItems.length > 0
                    ? `Archive Selected (${selectedItems.length})`
                    : `Archive All (${activeItems.length})`}
                </span>
              </button>

              {selectedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onRequestBatchAction('trash', selectedItems);
                    setSelectedIds(new Set());
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Trash ({selectedItems.length})</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {activeItems.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <ShieldCheck className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                Noise Vault is clear
              </p>
              <p className="text-xs text-slate-500">
                No promotional, cold outreach, or automated receipt threads are
                currently waiting in quarantine.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        checked={
                          activeItems.length > 0 &&
                          selectedIds.size === activeItems.length
                        }
                        onChange={toggleAll}
                        aria-label="Select all quarantined items"
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                    </th>
                    <th className="py-3 px-4">Thread &amp; Signals</th>
                    <th className="py-3 px-4 whitespace-nowrap">Category</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">
                      Risk Score
                    </th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {activeItems.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3.5 px-4 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggle(item.id)}
                          aria-label={`Select ${item.subject}`}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-md">
                        <p className="font-semibold text-slate-900">
                          {item.subject}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {item.senderName} · {item.senderEmail}
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          {item.signals.join(' · ')}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs font-medium text-slate-700 whitespace-nowrap">
                        {CATEGORY_LABEL[item.category]}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        <span
                          className={
                            item.score >= 85
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }
                        >
                          {item.score}/100
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {item.unsubscribeUrl && (
                            <a
                              href={item.unsubscribeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100"
                            >
                              <span>Unsubscribe</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onPromoteToInbox(item)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100"
                          >
                            Not noise
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestBatchAction('trash', [item])
                            }
                            className="px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50"
                          >
                            Trash
                          </button>
                        </div>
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
