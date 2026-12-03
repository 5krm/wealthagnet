import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import type { AccountSnapshot, Position } from '../../trading/types';
import type { Mandate } from '../../trading/mandate';
import { evaluateGuard, formatMoney, specFor } from '../../trading/risk';
import { readStored, writeStored } from '../../trading/storage';
import { Pill } from './ui';
import { cn } from '../../utils';

interface DayAnchor {
  day: string;
  equity: number;
  login: string;
}

function todayKey(offset: number): string {
  return new Date(Date.now() + offset * 3600_000).toISOString().slice(0, 10);
}

/** Tracks equity at the start of the (server) trading day to measure the daily loss limit. */
function useDayAnchor(account: AccountSnapshot | null, serverOffset: number): DayAnchor | null {
  const [anchor, setAnchor] = useState<DayAnchor | null>(() =>
    readStored<DayAnchor | null>('dayAnchor.v1', null)
  );
  useEffect(() => {
    if (!account) return;
    const day = todayKey(serverOffset);
    if (!anchor || anchor.day !== day || anchor.login !== account.login) {
      const next = { day, equity: account.equity, login: account.login };
      writeStored('dayAnchor.v1', next);
      setAnchor(next);
    }
  }, [account, anchor, serverOffset]);
  return anchor;
}

const Bar: React.FC<{ value: number; max: number; danger?: boolean }> = ({
  value,
  max,
  danger,
}) => {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="h-2 rounded-full bg-background-secondary overflow-hidden">
      <div
        className={cn(
          'h-full rounded-full transition-all',
          danger || pct > 80 ? 'bg-bear' : pct > 50 ? 'bg-gold-400' : 'bg-bull'
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
};

export const RiskPanel: React.FC<{
  account: AccountSnapshot | null;
  positions: Position[];
  mandate: Mandate;
}> = ({ account, positions, mandate }) => {
  const anchor = useDayAnchor(account, mandate.serverUtcOffset);
  const peaksRef = useRef<Record<string, number | null>>(readStored('guardPeaks.v1', {}));

  const currency = account?.currency ?? 'USD';
  const dayPnl = account && anchor ? account.equity - anchor.equity : 0;
  const dailyLimit = anchor ? (anchor.equity * mandate.dailyLossLimitPct) / 100 : 0;
  const dailyUsed = Math.max(0, -dayPnl);
  const dailyRoom = Math.max(0, dailyLimit - dailyUsed);

  const openRisk = useMemo(
    () =>
      positions.reduce((sum, p) => {
        if (p.stopLoss === null) return sum + Number.POSITIVE_INFINITY;
        const perUnit =
          p.side === 'buy' ? p.currentPrice - p.stopLoss : p.stopLoss - p.currentPrice;
        // Approximation for USD-quoted symbols on USD accounts; MT5 OrderCalcProfit is authoritative.
        return sum + Math.max(0, perUnit * specFor(p.symbol).contractSize * p.volume);
      }, 0),
    [positions]
  );
  const maxOpenRisk = account ? (account.equity * mandate.maxOpenRiskPct) / 100 : 0;
  const unprotected = positions.filter((p) => p.stopLoss === null);

  const guards = positions.map((p) => {
    const net = p.profit + p.swap;
    const g = evaluateGuard(net, peaksRef.current[p.ticket] ?? null, mandate.drawdownGuardPct);
    peaksRef.current[p.ticket] = g.peak;
    return { p, net, g };
  });
  useEffect(() => {
    const live = new Set(positions.map((p) => p.ticket));
    const pruned = Object.fromEntries(
      Object.entries(peaksRef.current).filter(([k]) => live.has(k))
    );
    peaksRef.current = pruned;
    writeStored('guardPeaks.v1', pruned);
  }, [positions]);

  const limitHit = dailyLimit > 0 && dailyUsed >= dailyLimit;

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="flex items-center gap-2">
        {limitHit || unprotected.length > 0 ? (
          <ShieldAlert className="w-4 h-4 text-text-danger" />
        ) : (
          <ShieldCheck className="w-4 h-4 text-text-success" />
        )}
        <span className="text-text-primary font-medium">
          {limitHit
            ? 'Daily loss limit reached — new entries blocked'
            : unprotected.length > 0
              ? `${unprotected.length} position(s) without a stop loss`
              : 'Within mandate limits'}
        </span>
      </div>

      <div>
        <div className="flex justify-between mb-1 text-text-secondary">
          <span>Daily loss used ({mandate.dailyLossLimitPct}%)</span>
          <span className="wa-num text-text-primary">
            {formatMoney(dailyUsed, currency)} / {formatMoney(dailyLimit, currency)}
          </span>
        </div>
        <Bar value={dailyUsed} max={dailyLimit} danger={limitHit} />
        <div className="mt-1 text-text-tertiary">
          Room left today:{' '}
          <span className="wa-num text-text-secondary">{formatMoney(dailyRoom, currency)}</span> ·
          Day P&amp;L{' '}
          <span className={cn('wa-num', dayPnl >= 0 ? 'text-text-success' : 'text-text-danger')}>
            {formatMoney(dayPnl, currency)}
          </span>
        </div>
      </div>

      <div>
        <div className="flex justify-between mb-1 text-text-secondary">
          <span>Open risk to stops ({mandate.maxOpenRiskPct}%)</span>
          <span className="wa-num text-text-primary">
            {Number.isFinite(openRisk) ? formatMoney(openRisk, currency) : 'Unbounded'} /{' '}
            {formatMoney(maxOpenRisk, currency)}
          </span>
        </div>
        <Bar
          value={Number.isFinite(openRisk) ? openRisk : maxOpenRisk}
          max={maxOpenRisk}
          danger={!Number.isFinite(openRisk)}
        />
      </div>

      <div className="flex justify-between text-text-secondary">
        <span>Positions</span>
        <span className="wa-num text-text-primary">
          {positions.length} / {mandate.maxPositions}
        </span>
      </div>

      <div className="border-t border-border-primary pt-2">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-text-secondary">
            Akram guard ·{' '}
            {mandate.exitMode === 'quick-take'
              ? `quick-take ${formatMoney(mandate.quickTakeAmount, currency)}`
              : `${mandate.drawdownGuardPct}% from peak`}
          </span>
        </div>
        {guards.length === 0 ? (
          <div className="text-text-tertiary">No open positions.</div>
        ) : (
          <div className="flex flex-col gap-1">
            {guards.map(({ p, net, g }) => {
              const quickHit = mandate.exitMode === 'quick-take' && net >= mandate.quickTakeAmount;
              const due = mandate.exitMode === 'quick-take' ? quickHit : g.triggered;
              return (
                <div key={p.ticket} className="flex items-center justify-between gap-2">
                  <span className="truncate text-text-secondary">
                    {p.symbol} {p.side} {p.volume}
                  </span>
                  <span className="wa-num text-text-tertiary">
                    peak {g.peak !== null ? formatMoney(g.peak, currency) : '—'} · exit{' '}
                    {g.exitLevel !== null ? formatMoney(g.exitLevel, currency) : '—'}
                  </span>
                  {due ? (
                    <Pill tone="danger" dot pulse>
                      Exit due
                    </Pill>
                  ) : (
                    <Pill tone="neutral">Armed</Pill>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
