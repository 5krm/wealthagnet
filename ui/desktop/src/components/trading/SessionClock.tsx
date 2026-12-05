import React, { useEffect, useState } from 'react';
import {
  MARKET_SESSIONS,
  formatInZone,
  formatServerTime,
  isFxWeekendClosed,
  isSessionOpen,
  minutesUntilOpen,
} from '../../trading/sessions';
import { Pill } from './ui';

export const SessionClock: React.FC<{ reportTimezone: string; serverUtcOffset: number }> = ({
  reportTimezone,
  serverUtcOffset,
}) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const closed = isFxWeekendClosed(now);
  const hourFrac = now.getUTCHours() + now.getUTCMinutes() / 60;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: 'Aden', value: formatInZone(now, reportTimezone, true) },
          {
            label: `Server (UTC${serverUtcOffset >= 0 ? '+' : ''}${serverUtcOffset})`,
            value: formatServerTime(now, serverUtcOffset, true),
          },
          { label: 'UTC', value: now.toISOString().slice(11, 19) },
        ].map((c) => (
          <div key={c.label} className="rounded-xl bg-background-secondary px-2 py-2">
            <div className="text-[10px] uppercase tracking-wide text-text-tertiary truncate">
              {c.label}
            </div>
            <div className="text-base font-semibold wa-num text-text-primary">{c.value}</div>
          </div>
        ))}
      </div>
      <div className="relative">
        <div className="flex justify-between text-[10px] text-text-tertiary mb-1 wa-num">
          {[0, 6, 12, 18, 24].map((h) => (
            <span key={h}>{String(h).padStart(2, '0')}:00</span>
          ))}
        </div>
        <div className="flex flex-col gap-1.5">
          {MARKET_SESSIONS.map((s) => {
            const open = !closed && isSessionOpen(s, now);
            const segments =
              s.openUtc < s.closeUtc
                ? [[s.openUtc, s.closeUtc]]
                : [
                    [s.openUtc, 24],
                    [0, s.closeUtc],
                  ];
            const mins = minutesUntilOpen(s, now);
            return (
              <div key={s.id} className="flex items-center gap-2">
                <span className="w-20 text-xs text-text-secondary truncate">{s.name}</span>
                <div className="relative flex-1 h-3 rounded-full bg-background-secondary overflow-hidden">
                  {segments.map(([a, b]) => (
                    <div
                      key={a}
                      className="absolute top-0 h-full rounded-full"
                      style={{
                        left: `${(a / 24) * 100}%`,
                        width: `${((b - a) / 24) * 100}%`,
                        background: s.color,
                        opacity: open ? 0.9 : 0.28,
                      }}
                    />
                  ))}
                  <div
                    className="absolute top-[-2px] h-[16px] w-[2px] bg-text-primary"
                    style={{ left: `${(hourFrac / 24) * 100}%` }}
                  />
                </div>
                <span className="w-16 text-right">
                  {open ? (
                    <Pill tone="success" dot pulse>
                      Open
                    </Pill>
                  ) : (
                    <span className="text-[11px] text-text-tertiary wa-num">
                      {closed
                        ? 'Weekend'
                        : `in ${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-[11px] text-text-tertiary">
        London/New York overlap (12:00–16:00 UTC) is usually the most liquid window for gold.
        Session hours shift with daylight saving; your broker&apos;s schedule is authoritative.
      </p>
    </div>
  );
};
