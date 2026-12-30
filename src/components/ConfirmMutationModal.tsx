import React, { useEffect } from 'react';
import { AlertTriangle, Archive, MailCheck, Send, Trash2, X } from 'lucide-react';
import type { PendingMutation } from '../types/gmail';

interface ConfirmMutationModalProps {
  mutation: PendingMutation | null;
  isExecuting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmMutationModal: React.FC<ConfirmMutationModalProps> = ({
  mutation,
  isExecuting,
  error,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!mutation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExecuting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mutation, isExecuting, onCancel]);

  if (!mutation) return null;

  let title = '';
  let description = '';
  let confirmLabel = 'Confirm';
  let isDestructive = false;
  let Icon = Archive;

  if (mutation.kind === 'archive') {
    const count = mutation.threadIds.length;
    title =
      count === 1
        ? 'Archive this thread?'
        : `Archive ${count} threads in Gmail?`;
    description =
      count === 1
        ? 'This removes the thread from your Gmail Inbox label. You can still find it in All Mail.'
        : `This will remove ${count} threads from your Gmail Inbox label. They remain searchable in All Mail.`;
    confirmLabel = count === 1 ? 'Archive Thread' : `Archive ${count} Threads`;
    Icon = Archive;
  } else if (mutation.kind === 'mark_read') {
    const count = mutation.threadIds.length;
    title = mutation.markAsRead
      ? count === 1
        ? 'Mark thread as read?'
        : `Mark ${count} threads as read?`
      : count === 1
        ? 'Mark thread as unread?'
        : `Mark ${count} threads as unread?`;
    description = mutation.markAsRead
      ? 'This updates the unread status directly in your Gmail mailbox.'
      : 'This marks the selected conversation as unread in your Gmail mailbox.';
    confirmLabel = mutation.markAsRead ? 'Mark as Read' : 'Mark as Unread';
    Icon = MailCheck;
  } else if (mutation.kind === 'trash') {
    const count = mutation.threadIds.length;
    title =
      count === 1
        ? 'Move thread to Trash?'
        : `Move ${count} threads to Trash?`;
    description =
      'Messages moved to Gmail Trash will be permanently deleted after 30 days.';
    confirmLabel = count === 1 ? 'Move to Trash' : `Trash ${count} Threads`;
    isDestructive = true;
    Icon = Trash2;
  } else if (mutation.kind === 'send_reply') {
    title = 'Send email via Gmail?';
    description = mutation.archiveAfterSend
      ? 'This will immediately send your reply and archive the thread from your Inbox.'
      : 'This will immediately send your reply from your Gmail account.';
    confirmLabel = mutation.archiveAfterSend
      ? 'Send & Archive'
      : 'Send Reply';
    Icon = Send;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-lg max-w-lg w-full overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                isDestructive
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-blue-50 text-blue-700 border border-blue-200'
              }`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <h3
              id="confirm-modal-title"
              className="font-display text-base font-semibold text-slate-900 truncate"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isExecuting}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-50"
            aria-label="Close confirmation dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">{description}</p>

          {mutation.kind === 'send_reply' ? (
            <div className="border border-slate-200 rounded-lg bg-slate-50 p-4 space-y-2.5 text-sm">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-medium text-slate-500 w-14 shrink-0">
                  To
                </span>
                <span className="text-slate-900 font-medium break-all">
                  {mutation.to}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-medium text-slate-500 w-14 shrink-0">
                  Subject
                </span>
                <span className="text-slate-900 font-medium">
                  {/^re:/i.test(mutation.subject)
                    ? mutation.subject
                    : `Re: ${mutation.subject}`}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200">
                <p className="text-xs font-medium text-slate-500 mb-1.5">
                  Message Preview
                </p>
                <div className="text-slate-800 whitespace-pre-wrap text-sm max-h-40 overflow-y-auto leading-relaxed">
                  {mutation.body}
                </div>
              </div>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-lg bg-slate-50 px-4 py-3">
              <p className="text-xs font-medium text-slate-500 mb-2">
                Affected threads ({mutation.threadIds.length})
              </p>
              <ul className="space-y-1.5 text-sm text-slate-800">
                {mutation.subjects.slice(0, 5).map((subj, idx) => (
                  <li key={idx} className="truncate">
                    · {subj}
                  </li>
                ))}
                {mutation.subjects.length > 5 && (
                  <li className="text-xs text-slate-500 pt-0.5">
                    + {mutation.subjects.length - 5} additional thread
                    {mutation.subjects.length - 5 === 1 ? '' : 's'}
                  </li>
                )}
              </ul>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isExecuting}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isExecuting}
            className={`px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 ${
              isDestructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {isExecuting ? 'Applying…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
