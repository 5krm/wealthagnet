import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Bot, Loader2, Pencil, RefreshCw, X } from 'lucide-react';
import type { AccountSnapshot, ClosedDeal, PendingOrder, Position } from '../../trading/types';
import type { Mt5Client } from '../../trading/market/mt5Bridge';
import type { TradeIntent } from '../../trading/market/mt5Trading';
import { formatMoney, formatPrice, specFor } from '../../trading/risk';
import { pnlClass, GhostButton, inputClass } from './ui';
import { Modal } from './Modal';
import { TradeFlowModal } from './TradeFlowModal';
import { cn } from '../../utils';

type Tab = 'open' | 'orders' | 'history';

const iconBtn =
  'rounded p-1 text-text-secondary hover:bg-background-tertiary hover:text-text-primary disabled:opacity-40';

export const PositionsTable: React.FC<{
  positions: Position[];
  orders: PendingOrder[];
  currency: string;
  client: Mt5Client | null;
  account: AccountSnapshot | null;
  accountRaw: Record<string, unknown> | null;
  /** Dry-run mandate: actions are only checked with the broker. */
  dryRun: boolean;
  /** Analysis mandate: no order actions at all. */
  readOnly: boolean;
  onChanged?: () => void;
  onAskAgentToClose: (p: Position) => void;
}> = ({
  positions,
  orders,
  currency,
  client,
  account,
  accountRaw,
  dryRun,
  readOnly,
  onChanged,
  onAskAgentToClose,
}) => {
  const [tab, setTab] = useState<Tab>('open');
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  const [editing, setEditing] = useState<Position | null>(null);
  const [sl, setSl] = useState('');
  const [tp, setTp] = useState('');
  const [history, setHistory] = useState<ClosedDeal[]>([]);
  const [historyDays, setHistoryDays] = useState(7);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const canAct = !!client && client.has('tradeCheck') && !readOnly;

  const loadHistory = useCallback(async () => {
    if (!client) return;
    setHistoryBusy(true);
    try {
      setHistory(await client.history(historyDays));
      setHistoryError(null);
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : String(e));
    } finally {
      setHistoryBusy(false);
    }
  }, [client, historyDays]);

  useEffect(() => {
    if (tab === 'history') void loadHistory();
  }, [tab, loadHistory]);

  const openEditor = (p: Position) => {
    setEditing(p);
    setSl(p.stopLoss !== null ? String(p.stopLoss) : '');
    setTp(p.takeProfit !== null ? String(p.takeProfit) : '');
  };

  const closedOut = history.filter((d) => d.entry !== 'in');
  const digitsFor = (s: string) => specFor(s).digits;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        <GhostButton active={tab === 'open'} onClick={() => setTab('open')}>
          Open ({positions.length})
        </GhostButton>
        <GhostButton active={tab === 'orders'} onClick={() => setTab('orders')}>
          Pending ({orders.length})
        </GhostButton>
        <GhostButton active={tab === 'history'} onClick={() => setTab('history')}>
          History
        </GhostButton>
        {tab === 'history' && (
          <div className="ml-auto flex items-center gap-1">
            <select
              className="rounded-md border border-border-secondary bg-background-secondary px-1.5 py-1 text-[11px]"
              value={historyDays}
              onChange={(e) => setHistoryDays(Number(e.target.value))}
            >
              {[1, 7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? 'Today' : `${d} days`}
                </option>
              ))}
            </select>
            <button className={iconBtn} onClick={() => void loadHistory()} title="Reload">
              {historyBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto">
        {tab === 'open' &&
          (positions.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-tertiary">
              {client
                ? 'No open positions. Waiting is a valid decision · الانتظار قرار.'
                : 'Connect MetaTrader 5 to see your positions.'}
            </div>
          ) : (
            <table className="w-full text-xs wa-num">
              <thead className="text-text-tertiary">
                <tr className="text-left">
                  <th className="py-1.5 font-medium">Symbol</th>
                  <th className="font-medium">Side</th>
                  <th className="font-medium text-right">Lot</th>
                  <th className="font-medium text-right">Open</th>
                  <th className="font-medium text-right">Price</th>
                  <th className="font-medium text-right">SL</th>
                  <th className="font-medium text-right">TP</th>
                  <th className="font-medium text-right">Net P&amp;L</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => {
                  const d = digitsFor(p.symbol);
                  const net = p.profit + p.swap;
                  return (
                    <tr key={p.ticket} className="border-t border-border-primary">
                      <td className="py-1.5 font-medium text-text-primary">
                        {p.symbol}
                        <span className="ml-1 text-[10px] text-text-tertiary">#{p.ticket}</span>
                      </td>
                      <td className={p.side === 'buy' ? 'text-text-success' : 'text-text-danger'}>
                        {p.side.toUpperCase()}
                      </td>
                      <td className="text-right">{p.volume.toFixed(2)}</td>
                      <td className="text-right">{formatPrice(p.openPrice, d)}</td>
                      <td className="text-right">{formatPrice(p.currentPrice, d)}</td>
                      <td
                        className={cn(
                          'text-right',
                          p.stopLoss === null && 'font-semibold text-text-danger'
                        )}
                      >
                        {p.stopLoss === null ? 'none' : formatPrice(p.stopLoss, d)}
                      </td>
                      <td className="text-right">
                        {p.takeProfit === null ? '—' : formatPrice(p.takeProfit, d)}
                      </td>
                      <td className={cn('text-right font-semibold', pnlClass(net))}>
                        {formatMoney(net, currency)}
                      </td>
                      <td className="whitespace-nowrap pl-2 text-right">
                        <button
                          className={iconBtn}
                          title="Modify SL / TP"
                          disabled={!canAct}
                          onClick={() => openEditor(p)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className={cn(iconBtn, 'hover:text-text-danger')}
                          title="Close position"
                          disabled={!canAct}
                          onClick={() =>
                            setIntent({
                              action: 'close_position',
                              symbol: p.symbol,
                              position: p.ticket,
                              volume: p.volume,
                            })
                          }
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className={iconBtn}
                          title="Ask the Execution Officer"
                          onClick={() => onAskAgentToClose(p)}
                        >
                          <Bot className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}

        {tab === 'orders' &&
          (orders.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-tertiary">No pending orders.</div>
          ) : (
            <table className="w-full text-xs wa-num">
              <thead className="text-text-tertiary">
                <tr className="text-left">
                  <th className="py-1.5 font-medium">Symbol</th>
                  <th className="font-medium">Type</th>
                  <th className="font-medium text-right">Lot</th>
                  <th className="font-medium text-right">Price</th>
                  <th className="font-medium text-right">SL</th>
                  <th className="font-medium text-right">TP</th>
                  <th className="font-medium text-right">Placed</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const d = digitsFor(o.symbol);
                  return (
                    <tr key={o.ticket} className="border-t border-border-primary">
                      <td className="py-1.5 font-medium text-text-primary">
                        {o.symbol}
                        <span className="ml-1 text-[10px] text-text-tertiary">#{o.ticket}</span>
                      </td>
                      <td className={o.side === 'buy' ? 'text-text-success' : 'text-text-danger'}>
                        {o.type.replace(/_/g, ' ')}
                      </td>
                      <td className="text-right">{o.volume.toFixed(2)}</td>
                      <td className="text-right">{formatPrice(o.price, d)}</td>
                      <td className="text-right">
                        {o.stopLoss === null ? '—' : formatPrice(o.stopLoss, d)}
                      </td>
                      <td className="text-right">
                        {o.takeProfit === null ? '—' : formatPrice(o.takeProfit, d)}
                      </td>
                      <td className="text-right text-text-secondary">
                        {new Date(o.time).toLocaleString()}
                      </td>
                      <td className="pl-2 text-right">
                        <button
                          className={cn(iconBtn, 'hover:text-text-danger')}
                          title="Cancel order"
                          disabled={!canAct}
                          onClick={() =>
                            setIntent({ action: 'cancel_order', symbol: o.symbol, order: o.ticket })
                          }
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}

        {tab === 'history' &&
          (historyError ? (
            <div className="whitespace-pre-wrap py-4 text-xs text-text-danger">{historyError}</div>
          ) : closedOut.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-tertiary">
              {historyBusy ? 'Loading mt5_history…' : 'No closed deals in this period.'}
            </div>
          ) : (
            <table className="w-full text-xs wa-num">
              <thead className="text-text-tertiary">
                <tr className="text-left">
                  <th className="py-1.5 font-medium">Time</th>
                  <th className="font-medium">Symbol</th>
                  <th className="font-medium">Side</th>
                  <th className="font-medium text-right">Lot</th>
                  <th className="font-medium text-right">Price</th>
                  <th className="font-medium text-right">Costs</th>
                  <th className="font-medium text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {closedOut.slice(0, 50).map((h) => (
                  <tr key={h.ticket} className="border-t border-border-primary">
                    <td className="py-1.5 text-text-secondary">
                      {new Date(h.time).toLocaleString()}
                    </td>
                    <td className="text-text-primary">
                      {h.symbol}
                      {h.positionId && (
                        <span className="ml-1 text-[10px] text-text-tertiary">
                          pos #{h.positionId}
                        </span>
                      )}
                    </td>
                    <td className={h.side === 'buy' ? 'text-text-success' : 'text-text-danger'}>
                      {h.side.toUpperCase()}
                    </td>
                    <td className="text-right">{h.volume.toFixed(2)}</td>
                    <td className="text-right">{formatPrice(h.price, digitsFor(h.symbol))}</td>
                    <td className="text-right text-text-secondary">
                      {formatMoney(h.commission + h.swap, currency)}
                    </td>
                    <td className={cn('text-right font-semibold', pnlClass(h.profit))}>
                      {formatMoney(h.profit, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border-secondary font-semibold">
                  <td colSpan={5} className="py-1.5 text-text-secondary">
                    {closedOut.length} closing deals
                  </td>
                  <td className="text-right text-text-secondary">
                    {formatMoney(
                      closedOut.reduce((s, h) => s + h.commission + h.swap, 0),
                      currency
                    )}
                  </td>
                  <td
                    className={cn(
                      'text-right',
                      pnlClass(closedOut.reduce((s, h) => s + h.profit, 0))
                    )}
                  >
                    {formatMoney(
                      closedOut.reduce((s, h) => s + h.profit, 0),
                      currency
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          ))}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        width="md"
        title={editing ? `Modify ${editing.symbol} #${editing.ticket}` : ''}
        subtitle="Empty field = remove that level. Widening a stop to avoid a loss is forbidden by the playbook."
        footer={
          <div className="flex w-full justify-end gap-2">
            <GhostButton onClick={() => setEditing(null)}>Cancel</GhostButton>
            <GhostButton
              onClick={() => {
                if (!editing) return;
                const slNum = sl.trim() ? Number(sl) : null;
                const tpNum = tp.trim() ? Number(tp) : null;
                if ((slNum !== null && !(slNum > 0)) || (tpNum !== null && !(tpNum > 0))) {
                  toast.error('Prices must be positive numbers');
                  return;
                }
                setIntent({
                  action: 'modify_position',
                  symbol: editing.symbol,
                  position: editing.ticket,
                  sl: slNum,
                  tp: tpNum,
                });
                setEditing(null);
              }}
            >
              Check & continue
            </GhostButton>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-text-secondary">Stop loss</span>
            <input className={inputClass} value={sl} onChange={(e) => setSl(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-secondary">Take profit</span>
            <input className={inputClass} value={tp} onChange={(e) => setTp(e.target.value)} />
          </label>
        </div>
      </Modal>

      <TradeFlowModal
        intent={intent}
        client={client}
        account={account}
        accountRaw={accountRaw}
        dryRun={dryRun}
        digits={intent?.symbol ? digitsFor(intent.symbol) : 2}
        onClose={() => setIntent(null)}
        onDone={(o) => {
          if (o.state === 'ok') toast.success(`MT5: ${o.status}`);
          else if (o.state === 'failed') toast.error(`MT5: ${o.message || o.status}`);
          onChanged?.();
          if (tab === 'history') void loadHistory();
        }}
      />
    </div>
  );
};
