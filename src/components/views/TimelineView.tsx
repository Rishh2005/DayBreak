import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Circle,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type {
  CalendarEventItem,
  DailyTask,
  FocusBlock,
  PriorityItem,
} from '../../types/agent';
import { todayDateKey } from '../../lib/agentFixtures';

interface TimelineViewProps {
  events: CalendarEventItem[];
  focusBlocks: FocusBlock[];
  tasks: DailyTask[];
  topPriorities: PriorityItem[];
  onCreateTask: (title: string, priority: DailyTask['priority']) => void;
  onToggleTask: (taskId: string) => void;
  onRunRollover: () => void;
}

function fmtTime(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  events,
  focusBlocks,
  tasks,
  topPriorities,
  onCreateTask,
  onToggleTask,
  onRunRollover,
}) => {
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newPriority, setNewPriority] =
    useState<DailyTask['priority']>('medium');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    onCreateTask(newTaskTitle.trim(), newPriority);
    setNewTaskTitle('');
  };

  const openCount = tasks.filter((t) => t.status === 'open').length;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Schedule &amp; Daily Timeline
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Unified view of Calendar events, deadlines, Action Needed items,
              and open focus windows.
            </p>
          </div>
          <button
            type="button"
            onClick={onRunRollover}
            disabled={openCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>End-of-Day Rollover ({openCount})</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Unified Chronological Events */}
          <div className="lg:col-span-7 space-y-5">
            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Today&apos;s Calendar &amp; Deadlines
                </h3>
                <span className="font-mono tabular-nums text-xs text-slate-500">
                  {todayDateKey()}
                </span>
              </div>

              {events.length === 0 ? (
                <div className="p-8 text-sm text-slate-500 text-center">
                  No calendar events synced yet. Use Dry-Run Simulation or
                  connect Calendar scope to populate.
                </div>
              ) : (
                events.map((evt) => (
                  <div
                    key={evt.id}
                    className={`px-6 py-4 flex items-start justify-between gap-4 ${
                      evt.isConflict ? 'bg-amber-50/60' : ''
                    }`}
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <span className="font-mono tabular-nums text-xs text-slate-500 w-20 shrink-0 pt-0.5">
                        {fmtTime(evt.startIso)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          {evt.title}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {evt.calendarName}
                          {evt.location ? ` · ${evt.location}` : ''}
                          {evt.isDeadline ? ' · Deadline' : ''}
                        </p>
                        {evt.isConflict && (
                          <p className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 mt-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Overlaps another meeting</span>
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                      {fmtTime(evt.endIso)}
                    </span>
                  </div>
                ))
              )}
            </section>

            {/* Open Focus Blocks */}
            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Computed Free Focus Blocks (45m+)
                </h3>
              </div>
              {focusBlocks.map((b, i) => (
                <div
                  key={i}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 text-sm"
                >
                  <span className="flex items-center gap-2 text-slate-800">
                    <CalendarClock className="w-4 h-4 text-blue-600" />
                    <span className="font-mono tabular-nums">
                      {fmtTime(b.startIso)} – {fmtTime(b.endIso)}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-600">
                    {b.durationMinutes} min
                  </span>
                </div>
              ))}
            </section>
          </div>

          {/* Right: Top 3 + Task Manager */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-6 py-4">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Top 3 Priorities
                </h3>
              </div>
              {topPriorities.map((p, i) => (
                <div key={p.id} className="px-6 py-3.5 flex items-start gap-3">
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-400 pt-0.5">
                    0{i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">
                      {p.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{p.source}</p>
                  </div>
                </div>
              ))}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Tasks &amp; Rollover Queue
                </h3>
              </div>

              <form
                onSubmit={handleSubmit}
                className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Add a task for today…"
                  className="flex-1 min-w-0 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
                <select
                  value={newPriority}
                  onChange={(e) =>
                    setNewPriority(e.target.value as DailyTask['priority'])
                  }
                  aria-label="Task priority"
                  className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                <button
                  type="submit"
                  className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shrink-0"
                  aria-label="Add task"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>

              <div className="divide-y divide-slate-200">
                {tasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="w-full px-5 py-3.5 flex items-start gap-3 text-left hover:bg-slate-50 transition-colors"
                  >
                    {task.status === 'done' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm ${
                          task.status === 'done'
                            ? 'line-through text-slate-400'
                            : 'font-medium text-slate-900'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {task.priority.charAt(0).toUpperCase() +
                          task.priority.slice(1)}{' '}
                        · Due {task.dueDate}
                        {task.status === 'rolled_over' && task.rolledOverFrom
                          ? ` · Rolled from ${task.rolledOverFrom}`
                          : ''}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
