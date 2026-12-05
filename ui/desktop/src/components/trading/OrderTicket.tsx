import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Bot, Loader2, Scale, Send, ShieldCheck } from 'lucide-react';
import type { AccountSnapshot, Position, Quote, Side } from '../../trading/types';
import type { Mandate } from '../../trading/mandate';
import { formatMoney, formatPrice, sizePosition, specFor } from '../../trading/risk';
import type { Mt5Client } from '../../trading/market/mt5Bridge';
import type { TradeIntent } from '../../trading/market/mt5Trading';
import { TradeFlowModal } from './TradeFlowModal';
import { inNewsBlackout, type CalendarEvent } from '../../trading/calendar';
import { isFxWeekendClosed } from '../../trading/sessions';
import { Field, GhostButton, GoldButton, inputClass } from './ui';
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

type OrderKind = 'market' | 'limit' | 'stop';

export const OrderTicket: React.FC<{
  symbol: string;
  quote: Quote | undefined;
  account: AccountSnapshot | null;
  accountRaw: Record<string, unknown> | null;
  positions: Position[];
  mandate: Mandate;
  events: CalendarEvent[];
  feedIsLive: boolean;
  client: Mt5Client | null;
  onExecuted?: () => void;
  onSendToExecution: (proposal: OrderProposal) => void;
}> = ({
  symbol,
  quote,
  account,
  accountRaw,
  positions,
  mandate,
  events,
  feedIsLive,
  client,
  onExecuted,
  onSendToExecution,
}) => {
  const spec = specFor(symbol);
  const [side, setSide] = useState<Side>('buy');
  const [kind, setKind] = useState<OrderKind>('market');
  const [pendingPrice, setPendingPrice] = useState<number>(0);
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  const [brokerLots, setBrokerLots] = useState<number | null>(null);
  const [brokerBusy, setBrokerBusy] = useState(false);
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

  useEffect(() => {
    setBrokerLots(null);
    if (quote) setPendingPrice(Number(((quote.bid + quote.ask) / 2).toFixed(spec.digits)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, kind]);

  const marketEntry = quote ? (side === 'buy' ? quote.ask : quote.bid) : 0;
  const entry = kind === 'market' ? marketEntry : pendingPrice;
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

  const lots = brokerLots !== null ? Math.min(brokerLots, mandate.maxLot) : sizing.lots;
  const canTrade = !!client && feedIsLive && client.has('tradeCheck');

  const proposal = (): OrderProposal => ({
    symbol,
    side,
    lots,
    entry: Number(entry.toFixed(digits)),
    stop: Number(stop.toFixed(digits)),
    takeProfit: tp !== null ? Number(tp.toFixed(digits)) : null,
    risk: sizing.estimatedRisk,
    currency,
  });

  const submit = () => {
    if (!quote || !canTrade) return;
    const p = proposal();
    setIntent({
      action: kind === 'market' ? 'market' : 'pending',
      symbol,
      side,
      volume: p.lots,
      ...(kind !== 'market' ? { price: p.entry, orderType: kind } : {}),
      sl: p.stop,
      tp: p.takeProfit,
      comment: 'WealthAgent ticket',
    });
  };

  const brokerSize = async () => {
    if (!client || !quote) return;
    setBrokerBusy(true);
    try {
      const res = await client.sizePosition({ symbol, side, riskPct, entry, stop });
      if (res.lots === null) toast.warn('mt5_size_position returned no volume');
      else {
        setBrokerLots(res.lots);
        toast.info(`Broker sizing: ${res.lots} lot`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBrokerBusy(false);
    }
  };

  const dryRun = mandate.mode === 'simulation';
  const actionLabel =
    mandate.mode === 'analysis'
      ? 'Analysis mode — calculator only'
      : !canTrade
        ? 'Connect MetaTrader 5 to trade'
        : dryRun
          ? `Check ${side === 'buy' ? 'Buy' : 'Sell'} ${lots.toFixed(2)} lot with broker`
          : `Review ${side === 'buy' ? 'Buy' : 'Sell'} ${lots.toFixed(2)} lot`;

  const canSubmit = allOk && mandate.mode !== 'analysis' && canTrade && lots > 0;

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

      <div className="flex gap-0.5 rounded-lg bg-background-secondary p-0.5">
        {(['market', 'limit', 'stop'] as OrderKind[]).map((k) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            className={cn(
              'flex-1 rounded-md px-2 py-1 text-[11px] font-medium capitalize',
              k === kind
                ? 'bg-background-tertiary text-gold-400'
                : 'text-text-secondary hover:text-text-primary'
            )}
          >
            {k === 'market' ? 'Market' : `${k} order`}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {kind !== 'market' && (
          <Field label="Pending price" className="col-span-2">
            <input
              type="number"
              step="any"
              min="0"
              className={inputClass}
              value={pendingPrice}
              onChange={(e) => setPendingPrice(Number(e.target.value))}
            />
          </Field>
        )}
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
        <span className="text-text-secondary font-semibold">
          {brokerLots !== null ? 'Lot (broker sizing)' : 'Lot (rounded down)'}
        </span>
        <span className="text-right text-gold-400 font-semibold text-sm">{lots.toFixed(2)}</span>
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

      {client?.has('sizePosition') && (
        <div className="flex items-center gap-2">
          <GhostButton onClick={() => void brokerSize()} disabled={brokerBusy || !quote}>
            {brokerBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Scale className="h-3.5 w-3.5" />
            )}
            Size with broker (mt5_size_position)
          </GhostButton>
          {brokerLots !== null && (
            <button
              className="text-[11px] text-text-tertiary hover:text-text-primary"
              onClick={() => setBrokerLots(null)}
            >
              Using broker lot {brokerLots} · reset
            </button>
          )}
        </div>
      )}

      <GoldButton onClick={submit} disabled={!canSubmit} className="py-2 text-sm">
        {mandate.mode === 'live' ? (
          <Send className="w-3.5 h-3.5" />
        ) : (
          <ShieldCheck className="w-3.5 h-3.5" />
        )}
        {actionLabel}
      </GoldButton>
      {mandate.mode !== 'analysis' && (
        <GhostButton
          onClick={() => quote && onSendToExecution(proposal())}
          disabled={!quote || lots <= 0}
          className="justify-center"
        >
          <Bot className="h-3.5 w-3.5" /> Ask the Execution Officer instead
        </GhostButton>
      )}
      <p className="text-[11px] text-text-tertiary">
        Orders go through mt5_trade_check first, then you confirm, then mt5_trade_execute with a
        unique request_id. The MCP server&apos;s MT5_TRADE_MODE still applies.
      </p>

      <TradeFlowModal
        intent={intent}
        client={client}
        account={account}
        accountRaw={accountRaw}
        dryRun={dryRun}
        digits={digits}
        onClose={() => setIntent(null)}
        onDone={(o) => {
          if (o.state === 'ok')
            toast.success(`MT5: ${o.status}${o.order ? ` · order #${o.order}` : ''}`);
          else if (o.state === 'failed') toast.error(`MT5: ${o.message || o.status}`);
          onExecuted?.();
        }}
      />
    </div>
  );
};
