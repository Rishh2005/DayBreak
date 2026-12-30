import React, { useState } from 'react';
import { ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type {
  WatchedSource,
  WatcherDigestItem,
  WatcherKind,
} from '../../types/agent';
import { extractSafeHttpUrl } from '../../lib/agentFixtures';

interface WatchersViewProps {
  sources: WatchedSource[];
  digestItems: WatcherDigestItem[];
  lastDigestKey: string | null;
  lastDigestDeduplicated: boolean;
  isRunningDigest: boolean;
  onAddSource: (src: {
    name: string;
    kind: WatcherKind;
    url: string;
    priorityWeight: number;
  }) => void;
  onToggleSource: (id: string) => void;
  onDeleteSource: (id: string) => void;
  onRunDigest: (period: 'morning' | 'evening') => void;
}

const KIND_LABELS: Record<WatcherKind, string> = {
  rss: 'RSS / Atom',
  github: 'GitHub Releases',
  jobs: 'Job Board',
  web_diff: 'Web Page Diff',
};

export const WatchersView: React.FC<WatchersViewProps> = ({
  sources,
  digestItems,
  lastDigestKey,
  lastDigestDeduplicated,
  isRunningDigest,
  onAddSource,
  onToggleSource,
  onDeleteSource,
  onRunDigest,
}) => {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<WatcherKind>('rss');
  const [url, setUrl] = useState('');
  const [weight, setWeight] = useState(75);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const safeUrl = extractSafeHttpUrl(url);
    if (!name.trim() || !safeUrl) {
      setFormError(
        'Enter a source name and a valid public https:// or http:// URL.'
      );
      return;
    }
    onAddSource({
      name: name.trim(),
      kind,
      url: safeUrl,
      priorityWeight: weight,
    });
    setName('');
    setUrl('');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Watched Sources &amp; Delta Digests
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Deduplicated updates from RSS feeds, GitHub releases, job boards,
              and monitored changelogs ranked by priority weight.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onRunDigest('morning')}
              disabled={isRunningDigest}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRunningDigest ? 'animate-spin' : ''}`}
              />
              <span>Run Morning Digest</span>
            </button>
            <button
              type="button"
              onClick={() => onRunDigest('evening')}
              disabled={isRunningDigest}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              Run Evening Digest
            </button>
          </div>
        </div>

        {lastDigestKey && (
          <div className="px-4 py-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-600 flex flex-wrap items-center gap-2">
            <span>Last digest run key:</span>
            <span className="font-mono text-slate-900">{lastDigestKey}</span>
            <span aria-hidden="true">·</span>
            <span>
              {lastDigestDeduplicated
                ? 'Idempotent cache hit (zero duplicates created)'
                : 'Fresh delta digest computed'}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sources Config */}
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleSubmit}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Add Watched Source
              </h3>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Source name (e.g. React Releases)"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as WatcherKind)}
                  aria-label="Source kind"
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="rss">RSS / Atom</option>
                  <option value="github">GitHub</option>
                  <option value="jobs">Job Board</option>
                  <option value="web_diff">Web Page Diff</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={weight}
                  onChange={(e) => setWeight(Number(e.target.value))}
                  aria-label="Priority weight"
                  className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
              {formError && (
                <p className="text-xs text-red-700">{formError}</p>
              )}
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Watcher</span>
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-5 py-3.5">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Configured Connectors ({sources.length})
                </h3>
              </div>
              {sources.map((src) => (
                <div
                  key={src.id}
                  className="px-5 py-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {src.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {KIND_LABELS[src.kind]} · Weight{' '}
                      <span className="font-mono tabular-nums">
                        {src.priorityWeight}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleSource(src.id)}
                      className={`px-2 py-1 text-xs font-medium rounded-md border transition-colors ${
                        src.enabled
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      {src.enabled ? 'On' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSource(src.id)}
                      aria-label={`Remove ${src.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Ranked Digest Items */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            <div className="px-6 py-4">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Ranked Digest Feed ({digestItems.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Concise summaries with direct citations instead of raw link dumps
              </p>
            </div>
            {digestItems.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Run a morning or evening digest to fetch deduplicated items.
              </div>
            ) : (
              digestItems.map((item) => (
                <article key={item.id} className="px-6 py-4 space-y-1.5">
                  <div className="flex items-start justify-between gap-4">
                    <h4 className="text-sm font-semibold text-slate-900">
                      {item.title}
                    </h4>
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-600 shrink-0">
                      {item.relevanceScore}/100
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {item.summary}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
                    <a
                      href={item.citationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                    >
                      <span>{item.citationLabel}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{item.digestPeriod}</span>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
