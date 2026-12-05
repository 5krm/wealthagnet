import React, { useEffect, useRef } from 'react';
import type { Quote } from '../../trading/types';
import { formatPrice, specFor } from '../../trading/risk';
import { Sparkline } from './ui';
import { cn } from '../../utils';

/** Horizontal strip of watchlist quotes with a short intraday sparkline built from observed mids. */
export const Watchlist: React.FC<{
  symbols: string[];
  quotes: Record<string, Quote>;
  active: string;
  onSelect: (s: string) => void;
}> = ({ symbols, quotes, active, onSelect }) => {
  const history = useRef<Record<string, number[]>>({});

  useEffect(() => {
    for (const s of symbols) {
      const q = quotes[s];
      if (!q) continue;
      const mid = (q.bid + q.ask) / 2;
      const arr = history.current[s] ?? [];
      if (arr[arr.length - 1] !== mid) arr.push(mid);
      history.current[s] = arr.slice(-60);
    }
  }, [quotes, symbols]);

  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {symbols.map((s) => {
        const q = quotes[s];
        const spec = specFor(s);
        const h = history.current[s] ?? [];
        const first = h[0];
        const mid = q ? (q.bid + q.ask) / 2 : undefined;
        const change = first && mid ? ((mid - first) / first) * 100 : 0;
        const spread = q ? Math.round((q.ask - q.bid) * Math.pow(10, spec.digits)) : null;
        return (
          <button
            key={s}
            onClick={() => onSelect(s)}
            className={cn(
              'flex min-w-[168px] flex-col rounded-xl border px-3 py-2 text-left transition-colors',
              active === s
                ? 'border-gold-400/60 bg-gold-400/5'
                : 'border-border-primary bg-background-primary hover:border-border-secondary'
            )}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">{s}</span>
              {q ? (
                <span
                  className={cn(
                    'text-[11px] wa-num',
                    change >= 0 ? 'text-text-success' : 'text-text-danger'
                  )}
                >
                  {change >= 0 ? '+' : ''}
                  {change.toFixed(2)}%
                </span>
              ) : (
                <span className="text-[11px] text-text-tertiary">no quote</span>
              )}
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <div className="text-sm font-semibold wa-num text-text-primary">
                  {q ? formatPrice(q.bid, spec.digits) : '—'}
                </div>
                <div className="text-[10px] text-text-tertiary wa-num">spread {spread ?? '—'}</div>
              </div>
              <Sparkline values={h} className="h-7 w-16" />
            </div>
          </button>
        );
      })}
    </div>
  );
};
