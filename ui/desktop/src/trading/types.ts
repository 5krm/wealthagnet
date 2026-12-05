export type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1';

export const TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

export const TIMEFRAME_MINUTES: Record<Timeframe, number> = {
  M1: 1,
  M5: 5,
  M15: 15,
  M30: 30,
  H1: 60,
  H4: 240,
  D1: 1440,
};

export interface Candle {
  /** Open time, epoch milliseconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  time: number;
}

export interface AccountSnapshot {
  login: string;
  server: string;
  /** 'demo' | 'real' | 'contest' | unknown string reported by the broker. */
  tradeMode: string;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number | null;
  profit: number;
}

export type Side = 'buy' | 'sell';

export interface Position {
  ticket: string;
  symbol: string;
  side: Side;
  volume: number;
  openPrice: number;
  currentPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  profit: number;
  swap: number;
  openTime: number;
  comment?: string;
}

export interface PendingOrder {
  ticket: string;
  symbol: string;
  /** e.g. buy_limit, sell_stop */
  type: string;
  side: Side;
  volume: number;
  price: number;
  stopLoss: number | null;
  takeProfit: number | null;
  time: number;
  comment?: string;
}

export interface ClosedDeal {
  ticket: string;
  order: string;
  positionId: string;
  symbol: string;
  side: Side;
  /** in / out / inout / unknown */
  entry: string;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  time: number;
  comment?: string;
}

/** `mt5` = MetaTrader 5 link is the source, `offline` = no live data (never simulated). */
export type FeedSource = 'mt5' | 'offline';

export interface FeedStatus {
  source: FeedSource;
  connected: boolean;
  /** Human readable detail (link phase, server, …). */
  detail: string;
  lastUpdate: number | null;
  /** Real error text from uv, the MCP server, or MetaTrader 5. */
  error?: string;
}

export interface MarketSnapshot {
  status: FeedStatus;
  account: AccountSnapshot | null;
  /** Raw `mt5_status` payload: used for expected_login / expected_server. */
  accountRaw: Record<string, unknown> | null;
  positions: Position[];
  orders: PendingOrder[];
  quotes: Record<string, Quote>;
  candles: Candle[];
}
