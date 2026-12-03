import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { AlertTriangle, Send } from 'lucide-react';
import type { AccountSnapshot, Position, Quote, Side } from '../../trading/types';
import type { Mandate } from '../../trading/mandate';
import { formatMoney, formatPrice, sizePosition, specFor } from '../../trading/risk';
import { openPaper } from '../../trading/market/paperBook';
import { inNewsBlackout, type CalendarEvent } from '../../trading/calendar';
import { isFxWeekendClosed } from '../../trading/sessions';
import { Field, GoldButton, inputClass } from './ui';
import { cn } from '../../utils';

export interface OrderProposal {
  symbol: string;
  side: Side;
  lots: number;
  entry: number;
  stop: number;
  takeProfit: number | null;
  risk: number;
  currency: string;
}

export function proposalToPrompt(p: OrderProposal, mandate: Mandate): string {
  const lines = [
    `Order proposal from the WealthAgent order ticket:`,
    `- ${p.side.toUpperCase()} ${p.symbol} ${p.lots} lot at market (ref ${p.entry})`,
    `- Stop loss ${p.stop}${p.takeProfit !== null ? `, take profit ${p.takeProfit}` : ''}`,
    `- Estimated risk ${p.risk.toFixed(2)} ${p.currency} (mandate ${mandate.riskPerTradePct}% per trade)`,
    '',
    'Run the full mt5-execution-safety pre-trade checklist with fresh MT5 data (account, spread, news, open risk, margin, lot rounding).',
    'Report the decision first. Do NOT send anything until I reply with the explicit confirmation word.',
  ];
  return lines.join('\n');
}

export const OrderTicket: React.FC<{
  symbol: string;
  quote: Quote | undefined;
  account: AccountSnapshot | null;
  positions: Position[];
  mandate: Mandate;
  events: CalendarEvent[];
  feedIsLive: boolean;
  onSendToExecution: (proposal: OrderProposal) => void;
}> = ({ symbol, quote, account, positions, mandate, events, feedIsLive, onSendToExecution }) => {
  const spec = specFor(symbol);
  const [side, setSide] = useState<Side>('buy');
  const [stopDistance, setStopDistance] = useState<number>(symbol.startsWith('XAU') ? 5 : 0.002);
  const [rr, setRr] = useState(2);
  const [riskPct, setRiskPct] = useState(mandate.riskPerTradePct);
  const [costPerLot, setCostPerLot] = useState(symbol.startsWith('XAU') ? 7 : 7);

  useEffect(() => setRiskPct(mandate.riskPerTradePct), [mandate.riskPerTradePct]);
  useEffect(() => {
    // Sensible default stop distance per symbol family.
    const s = symbol.toUpperCase();
    setStopDistance(
      s.startsWith('XAU')
        ? 5
        : s.includes('JPY')
          ? 0.25
          : s.startsWith('US30')
            ? 60
            : s.startsWith('BTC')
              ? 600
              : 0.002
    );
  }, [symbol]);

  const entry = quote ? (side === 'buy' ? quote.ask : quote.bid) : 0;
  const stop = side === 'buy' ? entry - stopDistance : entry + stopDistance;
  const tp =
    rr > 0 ? (side === 'buy' ? entry + stopDistance * rr : entry - stopDistance * rr) : null;
  const digits = spec.digits;
  const spreadPoints = quote ? Math.round((quote.ask - quote.bid) * Math.pow(10, digits)) : 0;

  const sizing = useMemo(
    () =>
      sizePosition({
        equity: account?.equity ?? 0,
        riskPct,
        entry,
        stop,
        costPerLot,
        spec,
        maxLot: mandate.maxLot,
      }),
    [account?.equity, riskPct, entry, stop, costPerLot, spec, mandate.maxLot]
  );

  const blackout = inNewsBlackout(events, mandate.newsBlackoutMinutes);
  const checks: Array<{ ok: boolean; label: string }> = [
    { ok: !!quote, label: 'Fresh quote' },
    { ok: !isFxWeekendClosed(new Date()) || symbol.startsWith('BTC'), label: 'Market open' },
    {
      ok: spreadPoints <= mandate.maxSpreadPoints,
      label: `Spread ${spreadPoints} ≤ ${mandate.maxSpreadPoints} pts`,
    },
    {
      ok: positions.length < mandate.maxPositions,
      label: `Positions ${positions.length} < ${mandate.maxPositions}`,
    },
    { ok: !blackout, label: blackout ? `News blackout: ${blackout.title}` : 'No news blackout' },
    { ok: !sizing.blocked && sizing.lots > 0, label: sizing.blocked ?? 'Lot within budget' },
    {
      ok: riskPct <= mandate.riskPerTradePct,
      label: `Risk ${riskPct}% ≤ mandate ${mandate.riskPerTradePct}%`,
    },
  ];
  const allOk = checks.every((c) => c.ok);
  const currency = account?.currency ?? 'USD';

  const submit = () => {
    if (!quote) return;
    const proposal: OrderProposal = {
      symbol,
      side,
      lots: sizing.lots,
      entry: Number(formatPrice(entry, digits).replace(/,/g, '')),
      stop: Number(stop.toFixed(digits)),
      takeProfit: tp !== null ? Number(tp.toFixed(digits)) : null,
      risk: sizing.estimatedRisk,
      currency,
    };
    if (mandate.mode === 'simulation' && !feedIsLive) {
      openPaper(symbol, side, sizing.lots, quote, proposal.stop, proposal.takeProfit, 'ticket');
      toast.success(
        `Paper ${side.toUpperCase()} ${sizing.lots} ${symbol} @ ${formatPrice(entry, digits)}`
      );
      return;
    }
    onSendToExecution(proposal);
  };

  const actionLabel =
    mandate.mode === 'analysis'
      ? 'Analysis mode — calculator only'
      : mandate.mode === 'simulation' && !feedIsLive
        ? `Paper ${side === 'buy' ? 'Buy' : 'Sell'} ${sizing.lots} lot`
        : mandate.mode === 'simulation'
          ? 'Switch feed to simulation to paper trade'
          : 'Send to Execution Officer';

  const canSubmit =
    allOk &&
    mandate.mode !== 'analysis' &&
    !(mandate.mode === 'simulation' && feedIsLive) &&
    sizing.lots > 0;

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="grid grid-cols-2 gap-2">
        {(['buy', 'sell'] as Side[]).map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={cn(
              'rounded-xl border px-3 py-2 text-left transition-colors',
              side === s
                ? s === 'buy'
                  ? 'border-bull/60 bg-bull/15'
                  : 'border-bear/60 bg-bear/15'
                : 'border-border-secondary hover:bg-background-tertiary'
            )}
          >
            <div
              className={cn(
                'text-[11px] font-semibold uppercase',
                s === 'buy' ? 'text-text-success' : 'text-text-danger'
              )}
            >
              {s === 'buy' ? 'Buy · شراء' : 'Sell · بيع'}
            </div>
            <div className="text-base font-semibold wa-num text-text-primary">
              {quote ? formatPrice(s === 'buy' ? quote.ask : quote.bid, digits) : '—'}
            </div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Stop distance (price)">
          <input
            type="number"
            step="any"
            min="0"
            className={inputClass}
            value={stopDistance}
            onChange={(e) => setStopDistance(Number(e.target.value))}
          />
        </Field>
        <Field label="Reward : risk (0 = no TP)">
          <input
            type="number"
            step="0.5"
            min="0"
            className={inputClass}
            value={rr}
            onChange={(e) => setRr(Number(e.target.value))}
          />
        </Field>
        <Field label="Risk % of equity">
          <input
            type="number"
            step="0.1"
            min="0"
            className={inputClass}
            value={riskPct}
            onChange={(e) => setRiskPct(Number(e.target.value))}
          />
        </Field>
        <Field label="Costs per lot (comm.+slip.)">
          <input
            type="number"
            step="0.5"
            min="0"
            className={inputClass}
            value={costPerLot}
            onChange={(e) => setCostPerLot(Number(e.target.value))}
          />
        </Field>
      </div>

      <div className="rounded-xl bg-background-secondary p-3 grid grid-cols-2 gap-x-3 gap-y-1 wa-num">
        <span className="text-text-secondary">Stop loss</span>
        <span className="text-right text-text-danger">
          {quote ? formatPrice(stop, digits) : '—'}
        </span>
        <span className="text-text-secondary">Take profit</span>
        <span className="text-right text-text-success">
          {quote && tp !== null ? formatPrice(tp, digits) : '—'}
        </span>
        <span className="text-text-secondary">Risk budget</span>
        <span className="text-right text-text-primary">{formatMoney(sizing.budget, currency)}</span>
        <span className="text-text-secondary">Loss per 1 lot</span>
        <span className="text-right text-text-primary">
          {formatMoney(sizing.lossPerLot, currency)}
        </span>
        <span className="text-text-secondary font-semibold">Lot (rounded down)</span>
        <span className="text-right text-gold-400 font-semibold text-sm">
          {sizing.lots.toFixed(2)}
        </span>
        {sizing.cappedBy && (
          <span className="col-span-2 text-right text-[11px] text-text-warning">
            Risk allows {(Math.floor(sizing.rawLots * 100) / 100).toFixed(2)} — capped by{' '}
            {sizing.cappedBy === 'mandate'
              ? `mandate max lot ${mandate.maxLot}`
              : 'broker max volume'}
          </span>
        )}
        <span className="text-text-secondary">Estimated risk</span>
        <span className="text-right text-text-primary">
          {formatMoney(sizing.estimatedRisk, currency)}
        </span>
      </div>

      <ul className="flex flex-col gap-0.5">
        {checks.map((c) => (
          <li
            key={c.label}
            className={cn(
              'flex items-center gap-1.5',
              c.ok ? 'text-text-secondary' : 'text-text-danger'
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', c.ok ? 'bg-bull' : 'bg-bear')} />
            {c.label}
          </li>
        ))}
      </ul>

      {mandate.mode === 'live' && (
        <div className="flex gap-1.5 text-[11px] text-text-warning">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          The Execution Officer re-checks everything on MT5 and waits for your explicit confirmation
          before sending.
        </div>
      )}

      <GoldButton onClick={submit} disabled={!canSubmit} className="py-2 text-sm">
        {mandate.mode === 'live' && <Send className="w-3.5 h-3.5" />}
        {actionLabel}
      </GoldButton>
    </div>
  );
};
