import React, { useEffect, useState } from 'react';
import { NotebookPen, Pencil, Trash2 } from 'lucide-react';
import {
  JOURNAL_KIND_META,
  journalStats,
  newJournalEntry,
  useJournal,
  type JournalEntry,
  type JournalKind,
} from '../../trading/journal';
import { breakEvenWinRate } from '../../trading/risk';
import { Modal } from './Modal';
import { Field, GhostButton, GoldButton, StatCard, inputClass } from './ui';
import { cn } from '../../utils';

const textareaClass = `${inputClass} min-h-[64px] resize-y`;

const EntryEditor: React.FC<{
  entry: JournalEntry | null;
  onClose: () => void;
  onSave: (e: JournalEntry) => void;
}> = ({ entry, onClose, onSave }) => {
  const [d, setD] = useState<JournalEntry | null>(entry);
  useEffect(() => setD(entry), [entry]);
  if (!d) return null;
  const set = <K extends keyof JournalEntry>(k: K, v: JournalEntry[K]) => setD({ ...d, [k]: v });
  return (
    <Modal
      open={!!entry}
      onClose={onClose}
      title="Journal entry · سجل التداول"
      subtitle="Decision first, then evidence, the strongest objection and what would prove you wrong."
      footer={
        <>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <GoldButton
            disabled={!d.decision.trim() && !d.title.trim()}
            onClick={() => {
              onSave(d);
              onClose();
            }}
          >
            Save entry
          </GoldButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(JOURNAL_KIND_META) as JournalKind[]).map((k) => (
            <button
              key={k}
              onClick={() => set('kind', k)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs',
                d.kind === k
                  ? 'text-text-primary'
                  : 'border-border-secondary text-text-secondary hover:bg-background-tertiary'
              )}
              style={
                d.kind === k
                  ? {
                      borderColor: JOURNAL_KIND_META[k].color,
                      background: `${JOURNAL_KIND_META[k].color}22`,
                    }
                  : undefined
              }
            >
              {JOURNAL_KIND_META[k].label} · {JOURNAL_KIND_META[k].labelAr}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Title" className="col-span-2">
            <input
              className={inputClass}
              value={d.title}
              onChange={(e) => set('title', e.target.value)}
            />
          </Field>
          <Field label="Symbol">
            <input
              className={inputClass}
              value={d.symbol}
              onChange={(e) => set('symbol', e.target.value)}
            />
          </Field>
        </div>
        <Field label="Decision · القرار">
          <textarea
            dir="auto"
            className={textareaClass}
            value={d.decision}
            onChange={(e) => set('decision', e.target.value)}
          />
        </Field>
        <Field label="Evidence · الدليل">
          <textarea
            dir="auto"
            className={textareaClass}
            value={d.evidence}
            onChange={(e) => set('evidence', e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Strongest objection · أقوى اعتراض">
            <textarea
              dir="auto"
              className={textareaClass}
              value={d.objection}
              onChange={(e) => set('objection', e.target.value)}
            />
          </Field>
          <Field label="Invalidation · الإبطال">
            <textarea
              dir="auto"
              className={textareaClass}
              value={d.invalidation}
              onChange={(e) => set('invalidation', e.target.value)}
            />
          </Field>
        </div>
        {d.kind === 'trade' && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Result in R (e.g. 1.8 or -1)">
              <input
                type="number"
                step="0.1"
                className={inputClass}
                value={d.resultR ?? ''}
                onChange={(e) =>
                  set('resultR', e.target.value === '' ? null : Number(e.target.value))
                }
              />
            </Field>
            <Field label="Followed the plan?">
              <select
                className={inputClass}
                value={d.planCompliant === null ? '' : d.planCompliant ? 'yes' : 'no'}
                onChange={(e) =>
                  set('planCompliant', e.target.value === '' ? null : e.target.value === 'yes')
                }
              >
                <option value="">Not assessed</option>
                <option value="yes">Yes — plan respected</option>
                <option value="no">No — rule broken</option>
              </select>
            </Field>
          </div>
        )}
        <Field label="Tags (comma separated)">
          <input
            className={inputClass}
            value={d.tags.join(', ')}
            onChange={(e) =>
              set(
                'tags',
                e.target.value
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean)
              )
            }
          />
        </Field>
      </div>
    </Modal>
  );
};

export const JournalPanel: React.FC<{ symbol: string; limit?: number; showStats?: boolean }> = ({
  symbol,
  limit,
  showStats,
}) => {
  const [entries, setEntries] = useJournal();
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const stats = journalStats(entries);
  const sorted = [...entries].sort((a, b) => b.createdAt - a.createdAt);
  const shown = limit ? sorted.slice(0, limit) : sorted;

  const save = (e: JournalEntry) =>
    setEntries((prev) =>
      prev.some((x) => x.id === e.id) ? prev.map((x) => (x.id === e.id ? e : x)) : [e, ...prev]
    );

  const winsR = entries
    .filter((e) => e.kind === 'trade' && (e.resultR ?? 0) > 0)
    .map((e) => e.resultR ?? 0);
  const lossesR = entries
    .filter((e) => e.kind === 'trade' && (e.resultR ?? 0) < 0)
    .map((e) => e.resultR ?? 0);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const beWr = winsR.length && lossesR.length ? breakEvenWinRate(avg(winsR), avg(lossesR)) : null;

  return (
    <div className="flex flex-col gap-3 text-xs">
      {showStats && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <StatCard label="Closed trades" value={stats.trades} />
          <StatCard
            label="Win rate"
            value={stats.winRate === null ? '—' : `${(stats.winRate * 100).toFixed(0)}%`}
            hint={beWr !== null ? `Break-even ${(beWr * 100).toFixed(0)}%` : undefined}
            tone={
              stats.winRate !== null && beWr !== null
                ? stats.winRate >= beWr
                  ? 'up'
                  : 'down'
                : 'neutral'
            }
          />
          <StatCard
            label="Total R"
            value={stats.totalR.toFixed(2)}
            tone={stats.totalR > 0 ? 'up' : stats.totalR < 0 ? 'down' : 'neutral'}
          />
          <StatCard
            label="Avg R / trade"
            value={stats.avgR === null ? '—' : stats.avgR.toFixed(2)}
          />
          <StatCard
            label="Plan compliance"
            value={
              stats.compliant + stats.violations
                ? `${Math.round((stats.compliant / (stats.compliant + stats.violations)) * 100)}%`
                : '—'
            }
            hint={`${stats.violations} rule breaks`}
            tone={stats.violations > 0 ? 'warn' : 'neutral'}
          />
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-text-tertiary">{entries.length} entries</span>
        <div className="flex gap-1">
          {(['idea', 'trade', 'wait', 'lesson'] as JournalKind[]).map((k) => (
            <GhostButton key={k} onClick={() => setEditing(newJournalEntry(k, symbol))}>
              {k === 'idea' && <NotebookPen className="w-3.5 h-3.5" />}+{' '}
              {JOURNAL_KIND_META[k].label}
            </GhostButton>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="py-4 text-center text-text-tertiary">
          Nothing logged yet. Record ideas, skipped trades and lessons — waiting is a decision too.
        </div>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {shown.map((e) => {
            const meta = JOURNAL_KIND_META[e.kind];
            return (
              <li key={e.id} className="group rounded-xl bg-background-secondary px-3 py-2">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ background: `${meta.color}22`, color: meta.color }}
                  >
                    {meta.labelAr}
                  </span>
                  <span className="font-mono text-[10px] text-text-tertiary">{e.id}</span>
                  <span className="text-text-primary font-medium truncate flex-1">
                    {e.title || e.symbol}
                  </span>
                  {e.resultR !== null && (
                    <span
                      className={cn(
                        'wa-num font-semibold',
                        e.resultR >= 0 ? 'text-text-success' : 'text-text-danger'
                      )}
                    >
                      {e.resultR > 0 ? '+' : ''}
                      {e.resultR}R
                    </span>
                  )}
                  <span className="text-text-tertiary">
                    {new Date(e.createdAt).toLocaleDateString()}
                  </span>
                  <button
                    className="p-0.5 text-text-tertiary opacity-0 group-hover:opacity-100 hover:text-text-primary"
                    onClick={() => setEditing(e)}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    className="p-0.5 text-text-tertiary opacity-0 group-hover:opacity-100 hover:text-text-danger"
                    onClick={() => setEntries((prev) => prev.filter((x) => x.id !== e.id))}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {e.decision && (
                  <p dir="auto" className="mt-1 text-text-secondary line-clamp-2">
                    {e.decision}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <EntryEditor entry={editing} onClose={() => setEditing(null)} onSave={save} />
    </div>
  );
};
