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
  /** 'demo' | 'real' | 'contest' | 'simulation' | unknown string reported by the broker. */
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

export type FeedSource = 'simulation' | 'mt5';

export interface FeedStatus {
  source: FeedSource;
  connected: boolean;
  /** Human readable detail (why we fell back to simulation, which MCP is used, …). */
  detail: string;
  lastUpdate: number | null;
  error?: string;
}

export interface MarketSnapshot {
  status: FeedStatus;
  account: AccountSnapshot | null;
  positions: Position[];
  quotes: Record<string, Quote>;
  candles: Candle[];
}
