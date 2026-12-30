import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Mail,
  MailOpen,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  GmailMessageParsed,
  PendingMutation,
  TriageBucket,
  TriagedThread,
} from '../types/gmail';
import { formatWaitDuration } from '../lib/gmailApi';

interface ThreadDetailPaneProps {
  thread: TriagedThread | null;
  userEmail: string;
  onRequestMutation: (mutation: PendingMutation) => void;
  onChangeBucket: (threadId: string, bucket: TriageBucket) => void;
}

const BUCKET_OPTIONS: Array<{ value: TriageBucket; label: string }> = [
  { value: 'action_needed', label: 'Action Needed' },
  { value: 'waiting_on_reply', label: 'Waiting on Reply' },
  { value: 'fyi_newsletter', label: 'FYI Newsletters' },
];

function resolveReplyTarget(
  thread: TriagedThread,
  userEmail: string
): { to: string; recipientName: string } {
  const normalizedMe = userEmail.trim().toLowerCase();
  const latest = thread.latestMessage;

  if (!latest.isFromMe && latest.from.email) {
    return {
      to: latest.from.email,
      recipientName: latest.from.name.split(' ')[0] || 'there',
    };
  }

  // If you sent the last message (Waiting on Reply), find the counterparty
  const otherSender = [...thread.messages]
    .reverse()
    .find(
      (m) =>
        !m.isFromMe &&
        m.from.email &&
        m.from.email.toLowerCase() !== normalizedMe
    );

  if (otherSender) {
    return {
      to: otherSender.from.email,
      recipientName: otherSender.from.name.split(' ')[0] || 'there',
    };
  }

  const recipientFromLatest = latest.to.find(
    (addr) => addr.email && addr.email.toLowerCase() !== normalizedMe
  );
  if (recipientFromLatest) {
    return {
      to: recipientFromLatest.email,
      recipientName: recipientFromLatest.name.split(' ')[0] || 'there',
    };
  }

  return {
    to: latest.to[0]?.email || latest.from.email || '',
    recipientName: 'there',
  };
}

export const ThreadDetailPane: React.FC<ThreadDetailPaneProps> = ({
  thread,
  userEmail,
  onRequestMutation,
  onChangeBucket,
}) => {
  const [expandedMessageIds, setExpandedMessageIds] = useState<Set<string>>(
    new Set()
  );
  const [renderMode, setRenderMode] = useState<'text' | 'html'>('text');
  const [replyBody, setReplyBody] = useState('');
  const [archiveAfterSend, setArchiveAfterSend] = useState(true);

  useEffect(() => {
    if (!thread) return;
    const latestId = thread.latestMessage.id;
    setExpandedMessageIds(new Set([latestId]));
    setRenderMode('text');
    setReplyBody('');
    setArchiveAfterSend(thread.bucket === 'action_needed');
  }, [thread?.id]);

  const replyTarget = useMemo(() => {
    if (!thread) return { to: '', recipientName: 'there' };
    return resolveReplyTarget(thread, userEmail);
  }, [thread, userEmail]);

  const templates = useMemo(() => {
    if (!thread) return [];
    const firstName = replyTarget.recipientName;

    if (thread.bucket === 'waiting_on_reply') {
      return [
        {
          id: 'bump',
          label: 'Gentle bump',
          text: `Hi ${firstName},\n\nJust floating this back to the top of your inbox in case it got buried. Let me know your thoughts when you have a moment.\n\nBest,`,
        },
        {
          id: 'eod',
          label: 'Check in before EOD',
          text: `Hi ${firstName},\n\nQuick check-in on this before end of day—let me know if you need anything else from my side to move forward.\n\nThanks,`,
        },
        {
          id: 'close',
          label: 'Close loop',
          text: `Hi ${firstName},\n\nFollowing up one last time on the thread below. If priorities have shifted, no worries at all—just let me know.\n\nBest,`,
        },
      ];
    }

    return [
      {
        id: 'confirm',
        label: 'Got it, will do',
        text: `Hi ${firstName},\n\nThanks for sending this over. I'll review it and get back to you shortly.\n\nBest,`,
      },
      {
        id: 'ack',
        label: 'Looks good',
        text: `Hi ${firstName},\n\nLooks great—approved on my end. Thanks for pulling this together.\n\nBest,`,
      },
      {
        id: 'schedule',
        label: 'Send times',
        text: `Hi ${firstName},\n\nHappy to connect on this. Would tomorrow morning or early afternoon work for a quick 15-minute sync?\n\nBest,`,
      },
    ];
  }, [thread?.id, thread?.bucket, replyTarget.recipientName]);

  if (!thread) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-10 text-center bg-white">
        <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mb-4">
          <Mail className="w-5 h-5" />
        </div>
        <h3 className="font-display text-base font-semibold text-slate-900">
          Select a thread to inspect
        </h3>
        <p className="text-sm text-slate-500 max-w-sm mt-1.5 leading-relaxed">
          Choose any conversation from your morning queue to read the full
          thread, reassign its bucket, or send a quick follow-up.
        </p>
      </div>
    );
  }

  const toggleMessageExpanded = (id: string) => {
    setExpandedMessageIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSendSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed || !replyTarget.to) return;

    onRequestMutation({
      kind: 'send_reply',
      threadId: thread.id,
      to: replyTarget.to,
      subject: thread.subject,
      body: trimmed,
      inReplyTo: thread.latestMessage.messageIdHeader,
      references: thread.latestMessage.referencesHeader,
      archiveAfterSend,
    });
  };

  const latestHasHtml = Boolean(thread.latestMessage.htmlBody);

  return (
    <div className="h-full flex flex-col bg-white min-w-0">
      {/* Thread Header & Actions */}
      <div className="px-6 py-4 border-b border-slate-200 space-y-3 shrink-0">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2
              className="font-display text-lg font-semibold text-slate-900 leading-snug"
              style={{ textWrap: 'balance' }}
            >
              {thread.subject}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1.5">
              <span
                className={`font-medium ${
                  thread.bucket === 'action_needed'
                    ? 'text-red-700'
                    : thread.bucket === 'waiting_on_reply'
                      ? 'text-amber-700'
                      : 'text-slate-700'
                }`}
              >
                {BUCKET_OPTIONS.find((b) => b.value === thread.bucket)?.label}
              </span>
              <span aria-hidden="true">·</span>
              <span>{thread.triageReason}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {thread.messages.length}{' '}
                {thread.messages.length === 1 ? 'msg' : 'msgs'}
              </span>
              {thread.bucket === 'waiting_on_reply' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-amber-700">
                    Waiting {formatWaitDuration(thread.waitDurationMs)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={thread.gmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Open in Gmail</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </a>
          </div>
        </div>

        {/* Action Toolbar + Re-Bucket Control */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 flex-wrap">
            {thread.isInInbox && (
              <button
                type="button"
                onClick={() =>
                  onRequestMutation({
                    kind: 'archive',
                    threadIds: [thread.id],
                    subjects: [thread.subject],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archive</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onRequestMutation({
                  kind: 'mark_read',
                  threadIds: [thread.id],
                  subjects: [thread.subject],
                  markAsRead: thread.isUnread,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {thread.isUnread ? (
                <>
                  <MailOpen className="w-3.5 h-3.5 text-slate-500" />
                  <span>Mark Read</span>
                </>
              ) : (
                <>
                  <Mail className="w-3.5 h-3.5 text-slate-500" />
                  <span>Mark Unread</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                onRequestMutation({
                  kind: 'trash',
                  threadIds: [thread.id],
                  subjects: [thread.subject],
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-200 rounded-lg hover:bg-red-50 hover:border-red-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Trash</span>
            </button>

            {thread.unsubscribeUrl && (
              <a
                href={thread.unsubscribeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Unsubscribe</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            )}
          </div>

          {/* Interactive Bucket Re-assignment Segmented Control */}
          <div
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
            role="group"
            aria-label="Reassign triage group"
          >
            {BUCKET_OPTIONS.map((opt) => {
              const active = thread.bucket === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeBucket(thread.id, opt.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Message Stack */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 bg-slate-50/40">
        {latestHasHtml && (
          <div className="flex items-center justify-end">
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setRenderMode('text')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  renderMode === 'text'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Clean Text
              </button>
              <button
                type="button"
                onClick={() => setRenderMode('html')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  renderMode === 'html'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Original HTML
              </button>
            </div>
          </div>
        )}

        <div className="border border-slate-200 rounded-xl bg-white divide-y divide-slate-200">
          {thread.messages.map((msg: GmailMessageParsed, index: number) => {
            const isExpanded = expandedMessageIds.has(msg.id);
            const isLast = index === thread.messages.length - 1;

            return (
              <div key={msg.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => toggleMessageExpanded(msg.id)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900 truncate">
                          {msg.isFromMe ? 'You' : msg.from.name}
                        </span>
                        {msg.from.email && (
                          <span className="text-xs text-slate-500 truncate hidden sm:inline">
                            {msg.from.email}
                          </span>
                        )}
                        {msg.isUnread && (
                          <span className="text-xs font-semibold text-blue-600 shrink-0">
                            · Unread
                          </span>
                        )}
                      </div>
                      {!isExpanded && (
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {msg.snippet}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap shrink-0">
                    {msg.dateFormatted}
                  </span>
                </button>

                {isExpanded && (
                  <div className="px-5 pb-5 pt-1 pl-12">
                    <div className="text-xs text-slate-500 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        To:{' '}
                        {msg.to.length > 0
                          ? msg.to.map((t) => t.name || t.email).join(', ')
                          : 'You'}
                      </span>
                      {msg.cc.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Cc: {msg.cc.map((c) => c.name || c.email).join(', ')}
                          </span>
                        </>
                      )}
                    </div>

                    {renderMode === 'html' && msg.htmlBody ? (
                      <iframe
                        sandbox=""
                        title={`Email content from ${msg.from.name}`}
                        srcDoc={msg.htmlBody}
                        className={`w-full border border-slate-200 rounded-lg bg-white ${
                          isLast ? 'h-[340px]' : 'h-[240px]'
                        }`}
                      />
                    ) : (
                      <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed break-words max-w-[72ch]">
                        {msg.textBody || msg.snippet || '(Empty message body)'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Reply & Follow-Up Composer */}
      <form
        onSubmit={handleSendSubmit}
        className="px-6 py-4 border-t border-slate-200 bg-white shrink-0 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-600 flex items-center gap-1.5 min-w-0">
            <span className="font-medium text-slate-500">
              {thread.bucket === 'waiting_on_reply' ? 'Follow-up to:' : 'Reply to:'}
            </span>
            <span className="font-medium text-slate-900 truncate">
              {replyTarget.to || 'No recipient found'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setReplyBody(tpl.text)}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <textarea
          value={replyBody}
          onChange={(e) => setReplyBody(e.target.value)}
          rows={3}
          placeholder={
            thread.bucket === 'waiting_on_reply'
              ? 'Write a quick follow-up nudge or pick a template above…'
              : 'Write a quick reply…'
          }
          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 resize-y min-h-[82px]"
        />

        <div className="flex items-center justify-between gap-4">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={archiveAfterSend}
              onChange={(e) => setArchiveAfterSend(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Archive thread after sending</span>
          </label>

          <button
            type="submit"
            disabled={!replyBody.trim() || !replyTarget.to}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {thread.bucket === 'waiting_on_reply'
                ? 'Send Follow-Up'
                : 'Send Reply'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
