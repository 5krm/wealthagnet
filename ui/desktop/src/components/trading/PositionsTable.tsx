import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { X } from 'lucide-react';
import type { Position, Quote } from '../../trading/types';
import { closePaper, loadBook } from '../../trading/market/paperBook';
import { formatMoney, formatPrice, specFor } from '../../trading/risk';
import { pnlClass, GhostButton } from './ui';
import { cn } from '../../utils';

export const PositionsTable: React.FC<{
  positions: Position[];
  quotes: Record<string, Quote>;
  currency: string;
  source: 'simulation' | 'mt5';
  onAskAgentToClose: (p: Position) => void;
}> = ({ positions, quotes, currency, source, onAskAgentToClose }) => {
  const [tab, setTab] = useState<'open' | 'history'>('open');
  const history = source === 'simulation' ? loadBook().closed : [];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1">
        <GhostButton active={tab === 'open'} onClick={() => setTab('open')}>
          Open ({positions.length})
        </GhostButton>
        {source === 'simulation' && (
          <GhostButton active={tab === 'history'} onClick={() => setTab('history')}>
            Paper history ({history.length})
          </GhostButton>
        )}
      </div>
      <div className="overflow-x-auto">
        {tab === 'open' ? (
          positions.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-tertiary">
              No open positions. Waiting is a valid decision · الانتظار قرار.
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
                  const d = specFor(p.symbol).digits;
                  const net = p.profit + p.swap;
                  return (
                    <tr key={p.ticket} className="border-t border-border-primary">
                      <td className="py-1.5 text-text-primary font-medium">{p.symbol}</td>
                      <td className={p.side === 'buy' ? 'text-text-success' : 'text-text-danger'}>
                        {p.side.toUpperCase()}
                      </td>
                      <td className="text-right">{p.volume.toFixed(2)}</td>
                      <td className="text-right">{formatPrice(p.openPrice, d)}</td>
                      <td className="text-right">{formatPrice(p.currentPrice, d)}</td>
                      <td
                        className={cn(
                          'text-right',
                          p.stopLoss === null && 'text-text-danger font-semibold'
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
                      <td className="text-right pl-2">
                        {source === 'simulation' ? (
                          <button
                            className="rounded p-1 text-text-secondary hover:bg-background-tertiary hover:text-text-danger"
                            title="Close paper position"
                            onClick={() => {
                              closePaper(p.ticket, quotes[p.symbol]);
                              toast.info(`Closed paper ${p.symbol} ${p.side} ${p.volume}`);
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            className="rounded px-1.5 py-0.5 text-[11px] text-text-secondary border border-border-secondary hover:bg-background-tertiary"
                            onClick={() => onAskAgentToClose(p)}
                          >
                            Close via agent
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        ) : history.length === 0 ? (
          <div className="py-6 text-center text-xs text-text-tertiary">
            No closed paper trades yet.
          </div>
        ) : (
          <table className="w-full text-xs wa-num">
            <thead className="text-text-tertiary">
              <tr className="text-left">
                <th className="py-1.5 font-medium">Closed</th>
                <th className="font-medium">Symbol</th>
                <th className="font-medium">Side</th>
                <th className="font-medium text-right">Lot</th>
                <th className="font-medium text-right">Open → Close</th>
                <th className="font-medium">Reason</th>
                <th className="font-medium text-right">P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 25).map((h) => {
                const d = specFor(h.symbol).digits;
                return (
                  <tr key={h.ticket} className="border-t border-border-primary">
                    <td className="py-1.5 text-text-secondary">
                      {new Date(h.closeTime).toLocaleString()}
                    </td>
                    <td className="text-text-primary">{h.symbol}</td>
                    <td className={h.side === 'buy' ? 'text-text-success' : 'text-text-danger'}>
                      {h.side.toUpperCase()}
                    </td>
                    <td className="text-right">{h.volume.toFixed(2)}</td>
                    <td className="text-right">
                      {formatPrice(h.openPrice, d)} → {formatPrice(h.closePrice, d)}
                    </td>
                    <td className="text-text-secondary">{h.reason}</td>
                    <td className={cn('text-right font-semibold', pnlClass(h.profit))}>
                      {formatMoney(h.profit, currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
