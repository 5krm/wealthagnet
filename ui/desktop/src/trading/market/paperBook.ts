/** Local paper-trading book used in simulation mode (no broker involved). */
import type { AccountSnapshot, Position, Quote, Side } from '../types';
import { readStored, writeStored, makeId } from '../storage';
import { specFor } from '../risk';

export interface PaperBook {
  startingBalance: number;
  realised: number;
  open: Omit<Position, 'currentPrice' | 'profit' | 'swap'>[];
  closed: Array<{
    ticket: string;
    symbol: string;
    side: Side;
    volume: number;
    openPrice: number;
    closePrice: number;
    openTime: number;
    closeTime: number;
    profit: number;
    reason: string;
  }>;
}

const KEY = 'paperBook.v1';

export const EMPTY_BOOK: PaperBook = { startingBalance: 10000, realised: 0, open: [], closed: [] };

export function loadBook(): PaperBook {
  return readStored<PaperBook>(KEY, EMPTY_BOOK);
}

export function saveBook(book: PaperBook): void {
  writeStored(KEY, book);
}

function pnl(side: Side, volume: number, open: number, price: number, symbol: string): number {
  const size = specFor(symbol).contractSize;
  const diff = side === 'buy' ? price - open : open - price;
  return diff * size * volume;
}

/** Mark-to-market open paper positions. Buys close at Bid, sells at Ask. */
export function markPositions(book: PaperBook, quotes: Record<string, Quote>): Position[] {
  return book.open.map((p) => {
    const q = quotes[p.symbol];
    const current = q ? (p.side === 'buy' ? q.bid : q.ask) : p.openPrice;
    return {
      ...p,
      currentPrice: current,
      profit: pnl(p.side, p.volume, p.openPrice, current, p.symbol),
      swap: 0,
    };
  });
}

export function paperAccount(book: PaperBook, positions: Position[]): AccountSnapshot {
  const floating = positions.reduce((s, p) => s + p.profit, 0);
  const balance = book.startingBalance + book.realised;
  const margin = positions.reduce(
    (s, p) => s + (p.openPrice * specFor(p.symbol).contractSize * p.volume) / 100,
    0
  );
  const equity = balance + floating;
  return {
    login: 'PAPER',
    server: 'WealthAgent Simulator',
    tradeMode: 'simulation',
    currency: 'USD',
    leverage: 100,
    balance,
    equity,
    margin,
    freeMargin: equity - margin,
    marginLevel: margin > 0 ? (equity / margin) * 100 : null,
    profit: floating,
  };
}

export function openPaper(
  symbol: string,
  side: Side,
  volume: number,
  quote: Quote,
  stopLoss: number | null,
  takeProfit: number | null,
  comment?: string
): PaperBook {
  const book = loadBook();
  const price = side === 'buy' ? quote.ask : quote.bid;
  book.open.push({
    ticket: makeId('P'),
    symbol,
    side,
    volume,
    openPrice: price,
    stopLoss,
    takeProfit,
    openTime: Date.now(),
    comment,
  });
  saveBook(book);
  return book;
}

export function closePaper(ticket: string, quote: Quote | undefined, reason = 'manual'): PaperBook {
  const book = loadBook();
  const idx = book.open.findIndex((p) => p.ticket === ticket);
  if (idx === -1) return book;
  const p = book.open[idx];
  const price = quote ? (p.side === 'buy' ? quote.bid : quote.ask) : p.openPrice;
  const profit = pnl(p.side, p.volume, p.openPrice, price, p.symbol);
  book.open.splice(idx, 1);
  book.realised += profit;
  book.closed.unshift({
    ticket: p.ticket,
    symbol: p.symbol,
    side: p.side,
    volume: p.volume,
    openPrice: p.openPrice,
    closePrice: price,
    openTime: p.openTime,
    closeTime: Date.now(),
    profit,
    reason,
  });
  book.closed = book.closed.slice(0, 200);
  saveBook(book);
  return book;
}

/** Apply stop-loss / take-profit hits for simulated positions. */
export function enforceStops(quotes: Record<string, Quote>): string[] {
  const book = loadBook();
  const hits: string[] = [];
  for (const p of [...book.open]) {
    const q = quotes[p.symbol];
    if (!q) continue;
    const exitPrice = p.side === 'buy' ? q.bid : q.ask;
    const slHit =
      p.stopLoss !== null && (p.side === 'buy' ? exitPrice <= p.stopLoss : exitPrice >= p.stopLoss);
    const tpHit =
      p.takeProfit !== null &&
      (p.side === 'buy' ? exitPrice >= p.takeProfit : exitPrice <= p.takeProfit);
    if (slHit || tpHit) {
      closePaper(p.ticket, q, slHit ? 'stop loss' : 'take profit');
      hits.push(
        `${p.symbol} ${p.side} ${p.volume} closed by ${slHit ? 'stop loss' : 'take profit'}`
      );
    }
  }
  return hits;
}

export function resetBook(startingBalance = 10000): void {
  saveBook({ ...EMPTY_BOOK, startingBalance });
}
