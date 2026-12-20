import { Calendar, Check, Clock, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ReminderItem } from '../lib/firebase';

interface ScheduleManagerProps {
  items: ReminderItem[];
  onAdd: (input: {
    title: string;
    kind: 'reminder' | 'schedule';
    scheduledTime: string;
    dateStr: string;
    priority: 'normal' | 'high';
  }) => Promise<string>;
  onToggle: (id: string, completed: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ScheduleManager({ items, onAdd, onToggle, onDelete }: ScheduleManagerProps) {
  const [filter, setFilter] = useState<'all' | 'schedule' | 'reminder'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'reminder' | 'schedule'>('reminder');
  const [scheduledTime, setScheduledTime] = useState('09:00');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<'normal' | 'high'>('normal');
  const [submitting, setSubmitting] = useState(false);

  const filtered = items.filter((item) => (filter === 'all' ? true : item.kind === filter));
  const pendingCount = items.filter((i) => !i.completed).length;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onAdd({ title: title.trim(), kind, scheduledTime, dateStr, priority });
      setTitle('');
      setShowAdd(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#141821] border border-white/[0.08] p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Daily Schedule & Reminders</h2>
          <p className="text-xs text-slate-400 tabular-nums">
            {pendingCount} pending · {items.length} total
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" />
          {showAdd ? 'Close' : 'Add Task'}
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0D12] border border-white/[0.06]">
        {(['all', 'schedule', 'reminder'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              filter === tab
                ? 'bg-[#1B202C] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab === 'all' ? 'All Items' : tab === 'schedule' ? 'Schedule' : 'Reminders'}
          </button>
        ))}
      </div>

      {showAdd && (
        <form onSubmit={handleSubmit} className="p-4 rounded-xl bg-[#1B202C] border border-white/10 space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300 block">Title</label>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Morning workout or Call bank"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Type</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'reminder' | 'schedule')}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="reminder">Reminder</option>
                <option value="schedule">Schedule Event</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'normal' | 'high')}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Date</label>
              <input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Time</label>
              <input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors"
          >
            {submitting ? 'Saving...' : 'Save Item'}
          </button>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="py-10 text-center space-y-2 border-t border-white/[0.06]">
          <Calendar className="w-7 h-7 text-slate-500 mx-auto" />
          <p className="text-sm text-slate-300">No items here yet</p>
          <p className="text-xs text-slate-500">
            Say &ldquo;Remind me to hit the gym tomorrow at 8 AM&rdquo; or tap Add Task.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {filtered.map((item) => (
            <li key={item.id} className="py-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => onToggle(item.id, !item.completed)}
                aria-label={item.completed ? 'Mark incomplete' : 'Mark complete'}
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors shrink-0 ${
                  item.completed
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-[#1B202C] text-slate-400 hover:text-white'
                }`}
              >
                <Check className="w-4 h-4" />
              </button>

              <div className="min-w-0 flex-1">
                <p
                  className={`text-sm font-medium truncate ${
                    item.completed ? 'line-through text-slate-500' : 'text-slate-100'
                  }`}
                >
                  {item.title}
                </p>
                <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                  <span className="capitalize">{item.kind}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Clock className="w-3 h-3" />
                    {item.dateStr} {item.scheduledTime}
                  </span>
                  {item.priority === 'high' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400 font-medium">High priority</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDelete(item.id)}
                aria-label={`Delete ${item.title}`}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
