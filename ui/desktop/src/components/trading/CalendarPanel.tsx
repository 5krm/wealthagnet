import React, { useEffect, useState } from 'react';
import { CalendarPlus, ExternalLink, Pencil, Trash2, BadgeCheck } from 'lucide-react';
import {
  EVENT_TEMPLATES,
  OFFICIAL_SOURCES,
  inNewsBlackout,
  newCalendarEvent,
  upcoming,
  useCalendar,
  type CalendarEvent,
  type Impact,
} from '../../trading/calendar';
import { formatInZone } from '../../trading/sessions';
import { Modal } from './Modal';
import { Field, GhostButton, GoldButton, Pill, inputClass } from './ui';
import { cn } from '../../utils';

function toLocalInput(iso: string): string {
  // datetime-local value in UTC (we label the field as UTC explicitly).
  return iso.slice(0, 16);
}

function relative(ms: number): string {
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3600_000);
  const m = Math.floor((abs % 3600_000) / 60_000);
  const s = h > 0 ? `${h}h ${m}m` : `${m}m`;
  return ms >= 0 ? `in ${s}` : `${s} ago`;
}

const impactTone: Record<Impact, 'danger' | 'warning' | 'neutral'> = {
  high: 'danger',
  medium: 'warning',
  low: 'neutral',
};

const EventEditor: React.FC<{
  event: CalendarEvent | null;
  onClose: () => void;
  onSave: (e: CalendarEvent) => void;
}> = ({ event, onClose, onSave }) => {
  const [draft, setDraft] = useState<CalendarEvent | null>(event);
  useEffect(() => setDraft(event), [event]);
  if (!draft) return null;
  const set = <K extends keyof CalendarEvent>(k: K, v: CalendarEvent[K]) =>
    setDraft({ ...draft, [k]: v });
  return (
    <Modal
      open={!!event}
      onClose={onClose}
      width="md"
      title={draft.title ? 'Edit event' : 'Add economic event'}
      subtitle="Enter times from the official schedule only — agents treat unverified events as uncertain."
      footer={
        <>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <GoldButton
            disabled={!draft.title.trim()}
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Save event
          </GoldButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Template">
          <select
            className={inputClass}
            value=""
            onChange={(e) => {
              const t = EVENT_TEMPLATES[Number(e.target.value)];
              if (t) setDraft({ ...draft, ...t });
            }}
          >
            <option value="">Choose a common gold-moving release…</option>
            {EVENT_TEMPLATES.map((t, i) => (
              <option key={t.title} value={i}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title">
          <input
            className={inputClass}
            value={draft.title}
            onChange={(e) => set('title', e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Release time (UTC)" className="col-span-2">
            <input
              type="datetime-local"
              className={inputClass}
              value={toLocalInput(draft.timeUtc)}
              onChange={(e) =>
                e.target.value && set('timeUtc', new Date(`${e.target.value}:00Z`).toISOString())
              }
            />
          </Field>
          <Field label="Impact">
            <select
              className={inputClass}
              value={draft.impact}
              onChange={(e) => set('impact', e.target.value as Impact)}
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </Field>
          <Field label="Currency">
            <input
              className={inputClass}
              value={draft.currency}
              onChange={(e) => set('currency', e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Forecast">
            <input
              className={inputClass}
              value={draft.forecast}
              onChange={(e) => set('forecast', e.target.value)}
            />
          </Field>
          <Field label="Previous">
            <input
              className={inputClass}
              value={draft.previous}
              onChange={(e) => set('previous', e.target.value)}
            />
          </Field>
          <Field label="Actual">
            <input
              className={inputClass}
              value={draft.actual}
              onChange={(e) => set('actual', e.target.value)}
            />
          </Field>
          <Field label="Source" className="col-span-2">
            <input
              className={inputClass}
              value={draft.source}
              onChange={(e) => set('source', e.target.value)}
              placeholder="e.g. bls.gov"
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-text-primary">
          <input
            type="checkbox"
            checked={draft.verified}
            onChange={(e) => set('verified', e.target.checked)}
          />
          Time verified against the official source
        </label>
      </div>
    </Modal>
  );
};

export const CalendarPanel: React.FC<{
  blackoutMinutes: number;
  reportTimezone: string;
  compact?: boolean;
}> = ({ blackoutMinutes, reportTimezone, compact }) => {
  const [events, setEvents] = useCalendar();
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((v) => v + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const now = Date.now();
  const list = compact
    ? upcoming(events, now, 72)
    : [...events].sort((a, b) => Date.parse(a.timeUtc) - Date.parse(b.timeUtc));
  const blackout = inNewsBlackout(events, blackoutMinutes, now);

  const save = (e: CalendarEvent) =>
    setEvents((prev) =>
      prev.some((x) => x.id === e.id) ? prev.map((x) => (x.id === e.id ? e : x)) : [...prev, e]
    );

  return (
    <div className="flex flex-col gap-2 text-xs">
      {blackout && (
        <div className="rounded-xl border border-border-danger/40 bg-background-danger/10 px-3 py-2 text-text-danger font-medium">
          News blackout · {blackout.title} ({relative(Date.parse(blackout.timeUtc) - now)}) — no new
          entries.
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-text-tertiary">
          {compact ? 'Next 72 hours' : `${events.length} events`} · times in {reportTimezone}
        </span>
        <GhostButton onClick={() => setEditing(newCalendarEvent())}>
          <CalendarPlus className="w-3.5 h-3.5" /> Add
        </GhostButton>
      </div>
      {list.length === 0 ? (
        <div className="py-4 text-center text-text-tertiary">
          No events scheduled. Add FOMC, CPI, NFP and PCE times from the official calendars below.
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-border-primary">
          {list.map((e) => {
            const t = Date.parse(e.timeUtc);
            const past = t < now;
            return (
              <li key={e.id} className={cn('flex items-center gap-2 py-1.5', past && 'opacity-50')}>
                <Pill tone={impactTone[e.impact]}>{e.impact}</Pill>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1 text-text-primary truncate">
                    {e.title}
                    {e.verified && (
                      <BadgeCheck className="w-3.5 h-3.5 text-text-success flex-shrink-0" />
                    )}
                  </div>
                  <div className="text-text-tertiary wa-num truncate">
                    {e.currency} ·{' '}
                    {new Date(t).toLocaleDateString(undefined, {
                      timeZone: reportTimezone,
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}{' '}
                    {formatInZone(new Date(t), reportTimezone)} · {relative(t - now)}
                    {(e.forecast || e.previous || e.actual) &&
                      ` · F ${e.forecast || '–'} / P ${e.previous || '–'} / A ${e.actual || '–'}`}
                  </div>
                </div>
                <button
                  className="p-1 text-text-tertiary hover:text-text-primary"
                  onClick={() => setEditing(e)}
                  title="Edit"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  className="p-1 text-text-tertiary hover:text-text-danger"
                  onClick={() => setEvents((prev) => prev.filter((x) => x.id !== e.id))}
                  title="Delete"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!compact && (
        <div className="mt-2 rounded-xl bg-background-secondary p-3">
          <div className="text-text-secondary font-medium mb-1">Official schedules</div>
          <ul className="flex flex-col gap-1">
            {OFFICIAL_SOURCES.map((s) => (
              <li key={s.url}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-text-info hover:underline"
                  onClick={(ev) => {
                    if (window.electron?.openExternal) {
                      ev.preventDefault();
                      void window.electron.openExternal(s.url);
                    }
                  }}
                >
                  {s.name} <ExternalLink className="w-3 h-3" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <EventEditor event={editing} onClose={() => setEditing(null)} onSave={save} />
    </div>
  );
};
