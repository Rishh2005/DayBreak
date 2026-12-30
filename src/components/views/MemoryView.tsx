import React, { useState } from 'react';
import { RotateCcw, Save, Trash2 } from 'lucide-react';
import type { EphemeralSummary, UserPreferences } from '../../types/agent';

interface MemoryViewProps {
  preferences: UserPreferences;
  ephemeralSummaries: EphemeralSummary[];
  onSavePreferences: (prefs: UserPreferences) => void;
  onClearEphemeral: () => void;
  onResetMemory: () => void;
}

export const MemoryView: React.FC<MemoryViewProps> = ({
  preferences,
  ephemeralSummaries,
  onSavePreferences,
  onClearEphemeral,
  onResetMemory,
}) => {
  const [vipText, setVipText] = useState(preferences.vipSenders.join(', '));
  const [quietStart, setQuietStart] = useState(preferences.quietHoursStart);
  const [quietEnd, setQuietEnd] = useState(preferences.quietHoursEnd);
  const [timezone, setTimezone] = useState(preferences.timezone);
  const [toneRules, setToneRules] = useState(preferences.toneRules);
  const [weights, setWeights] = useState<Record<string, number>>(
    preferences.topicWeights
  );
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const vipSenders = vipText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onSavePreferences({
      vipSenders,
      quietHoursStart: quietStart,
      quietHoursEnd: quietEnd,
      timezone: timezone.trim() || 'America/Los_Angeles',
      toneRules: toneRules.trim(),
      topicWeights: weights,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Personal Memory &amp; Preferences
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Persistent rules are kept separate from short-lived thread
              summaries so you can inspect, edit, or reset them at any time.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetMemory}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Memory</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Persistent Preferences */}
          <form
            onSubmit={handleSave}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Persistent Preferences
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Applied across Gmail triage, Noise Vault allowlisting, focus
                blocks, and drafted replies.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vip-senders"
                className="text-xs font-semibold text-slate-700"
              >
                VIP Allowlist Senders (comma-separated)
              </label>
              <input
                id="vip-senders"
                type="text"
                value={vipText}
                onChange={(e) => setVipText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="quiet-start"
                  className="text-xs font-semibold text-slate-700"
                >
                  Quiet Hours Start
                </label>
                <input
                  id="quiet-start"
                  type="time"
                  value={quietStart}
                  onChange={(e) => setQuietStart(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="quiet-end"
                  className="text-xs font-semibold text-slate-700"
                >
                  Quiet Hours End
                </label>
                <input
                  id="quiet-end"
                  type="time"
                  value={quietEnd}
                  onChange={(e) => setQuietEnd(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="tz"
                  className="text-xs font-semibold text-slate-700"
                >
                  Timezone
                </label>
                <input
                  id="tz"
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="tone-rules"
                className="text-xs font-semibold text-slate-700"
              >
                Reply Tone Rules
              </label>
              <textarea
                id="tone-rules"
                rows={3}
                value={toneRules}
                onChange={(e) => setToneRules(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-3 pt-1">
              <p className="text-xs font-semibold text-slate-700">
                Topic Priority Weights (0–100)
              </p>
              {Object.entries(weights).map(([topic, val]) => (
                <div key={topic} className="flex items-center gap-4">
                  <span className="text-xs capitalize text-slate-700 w-28 shrink-0">
                    {topic}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={val}
                    onChange={(e) =>
                      setWeights((prev) => ({
                        ...prev,
                        [topic]: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-blue-600"
                  />
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-800 w-8 text-right">
                    {val}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-emerald-700 font-medium">
                {savedNotice ? 'Preferences saved' : ''}
              </span>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Preferences</span>
              </button>
            </div>
          </form>

          {/* Ephemeral Thread Summaries */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            <div className="px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Ephemeral Thread Summaries
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auto-expiring working context ({ephemeralSummaries.length})
                </p>
              </div>
              {ephemeralSummaries.length > 0 && (
                <button
                  type="button"
                  onClick={onClearEphemeral}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-red-700 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {ephemeralSummaries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No ephemeral thread summaries stored right now.
              </div>
            ) : (
              ephemeralSummaries.map((item) => (
                <div key={item.threadId} className="px-5 py-4 space-y-1">
                  <p className="font-mono text-xs text-slate-400">
                    {item.threadId}
                  </p>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {item.summary}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    Expires {new Date(item.expiresAt).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
