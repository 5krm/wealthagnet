/**
 * Deterministic market simulator used when no MetaTrader 5 MCP server is connected.
 * Prices are SYNTHETIC — they only exist so the dashboard, risk tools and paper
 * trading can be exercised safely. They are always labelled as simulation in the UI.
 */
import type { Candle, Quote, Timeframe } from '../types';
import { TIMEFRAME_MINUTES } from '../types';

interface SymbolModel {
  base: number;
  /** Typical relative volatility per 1-minute step. */
  vol: number;
  spread: number;
  digits: number;
}

const MODELS: Record<string, SymbolModel> = {
  XAUUSD: { base: 4185, vol: 0.00045, spread: 0.25, digits: 2 },
  EURUSD: { base: 1.1625, vol: 0.00012, spread: 0.00008, digits: 5 },
  GBPUSD: { base: 1.3315, vol: 0.00014, spread: 0.0001, digits: 5 },
  USDJPY: { base: 154.2, vol: 0.00013, spread: 0.012, digits: 3 },
  US30: { base: 47650, vol: 0.00022, spread: 2.0, digits: 1 },
  BTCUSD: { base: 92500, vol: 0.0011, spread: 18, digits: 2 },
};

function modelFor(symbol: string): SymbolModel {
  const key = Object.keys(MODELS).find((k) => symbol.toUpperCase().startsWith(k));
  return key ? MODELS[key] : MODELS.XAUUSD;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG — small, fast, deterministic. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const MINUTE = 60_000;

/**
 * Price at a given minute, generated as a seeded random walk anchored to a daily
 * seed so that every timeframe shows the same underlying path.
 */
function minutePath(symbol: string, fromMinute: number, toMinute: number): number[] {
  const model = modelFor(symbol);
  // Anchor each UTC day to a deterministic drift so the path is stable across reloads.
  const dayStart = Math.floor(fromMinute / 1440) * 1440;
  const rand = rng(hashString(`${symbol}:${dayStart}`));
  let price = model.base * (1 + (rand() - 0.5) * 0.02);
  const out: number[] = [];
  let trend = 0;
  for (let m = dayStart; m <= toMinute; m++) {
    if ((m - dayStart) % 90 === 0) trend = (rand() - 0.5) * model.vol * 0.6;
    const hour = Math.floor((m % 1440) / 60);
    // Busier London/NY hours.
    const sessionBoost = hour >= 7 && hour < 17 ? 1.4 : hour >= 12 && hour < 21 ? 1.25 : 0.7;
    price *= 1 + trend + gaussian(rand) * model.vol * sessionBoost;
    if (m >= fromMinute) out.push(price);
  }
  return out;
}

export function simulatedCandles(
  symbol: string,
  timeframe: Timeframe,
  count: number,
  now = Date.now()
): Candle[] {
  const tf = TIMEFRAME_MINUTES[timeframe];
  const nowMinute = Math.floor(now / MINUTE);
  const lastOpen = Math.floor(nowMinute / tf) * tf;
  const firstOpen = lastOpen - (count - 1) * tf;
  const candles: Candle[] = [];
  // Generate day by day to keep the per-day seed stable.
  const series: { minute: number; price: number }[] = [];
  let cursor = firstOpen;
  while (cursor <= nowMinute) {
    const dayEnd = Math.min(Math.floor(cursor / 1440) * 1440 + 1439, nowMinute);
    const prices = minutePath(symbol, cursor, dayEnd);
    prices.forEach((p, i) => series.push({ minute: cursor + i, price: p }));
    cursor = dayEnd + 1;
  }
  const digits = modelFor(symbol).digits;
  const round = (v: number) => Number(v.toFixed(digits));
  for (let open = firstOpen; open <= lastOpen; open += tf) {
    const slice = series.filter((s) => s.minute >= open && s.minute < open + tf);
    if (slice.length === 0) continue;
    const prices = slice.map((s) => s.price);
    candles.push({
      time: open * MINUTE,
      open: round(prices[0]),
      high: round(Math.max(...prices)),
      low: round(Math.min(...prices)),
      close: round(prices[prices.length - 1]),
      volume: Math.round(slice.length * (80 + (hashString(`${symbol}${open}`) % 140))),
    });
  }
  return candles;
}

export function simulatedQuote(symbol: string, now = Date.now()): Quote {
  const model = modelFor(symbol);
  const minute = Math.floor(now / MINUTE);
  const [last] = minutePath(symbol, minute, minute);
  // Sub-minute jitter so the ticker feels alive.
  const jitter =
    (rng(hashString(`${symbol}:${Math.floor(now / 1500)}`))() - 0.5) * model.vol * last * 0.6;
  const mid = last + jitter;
  const digits = model.digits;
  return {
    symbol,
    bid: Number((mid - model.spread / 2).toFixed(digits)),
    ask: Number((mid + model.spread / 2).toFixed(digits)),
    time: now,
  };
}

export function symbolDigits(symbol: string): number {
  return modelFor(symbol).digits;
}
