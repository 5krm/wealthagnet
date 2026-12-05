/**
 * Renderer-side MetaTrader 5 client.
 *
 * Calls the MT5 MCP server through the Electron main process (`window.electron.mt5`),
 * which runs `uv --directory <project> run --locked mt5-mcp` (metatrader5-local-mcp)
 * directly — no agent session and no AI provider involved.
 *
 * Tools are resolved by capability: the `mt5_*` names of metatrader5-local-mcp come
 * first, older MT5 MCP servers (metatrader-mcp-server naming) are kept as fallbacks.
 */
import type { Mt5Bridge, Mt5CallResponse, Mt5ToolInfo } from '../../mt5/types';
import type {
  AccountSnapshot,
  Candle,
  ClosedDeal,
  PendingOrder,
  Position,
  Quote,
  Side,
  Timeframe,
} from '../types';
import { isBrowserPreview } from '../branding';

export { parseLoose } from '../../mt5/result';

export const MT5_DEFAULT_EXTENSION_NAME = 'metatrader5';

export const TOOL_ALIASES = {
  status: ['mt5_status', 'get_account_info', 'account_info', 'get_account', 'mt5_account_info'],
  positions: ['mt5_positions', 'get_all_positions', 'positions_get', 'get_positions'],
  orders: ['mt5_orders', 'get_all_pending_orders', 'get_pending_orders', 'orders_get'],
  history: ['mt5_history', 'get_deals', 'history_deals_get'],
  quote: ['mt5_quote', 'get_symbol_price', 'symbol_info_tick', 'get_tick', 'get_quote'],
  candles: ['mt5_bars', 'get_candles_latest', 'copy_rates_from_pos', 'get_candles', 'get_rates'],
  symbols: ['mt5_symbols', 'get_all_symbols', 'get_symbols'],
  analyze: ['mt5_analyze'],
  sizePosition: ['mt5_size_position'],
  tradeCheck: ['mt5_trade_check'],
  tradeExecute: ['mt5_trade_execute'],
  tradeStatus: ['mt5_trade_status'],
} as const;

export type Mt5Capability = keyof typeof TOOL_ALIASES;

/** Tools that only read state — used to build read-only allowlists for analyst agents. */
export const MT5_READ_ONLY_TOOLS = [
  // metatrader5-local-mcp
  'mt5_status',
  'mt5_symbols',
  'mt5_symbol',
  'mt5_market_watch',
  'mt5_quote',
  'mt5_bars',
  'mt5_ticks',
  'mt5_market_depth',
  'mt5_positions',
  'mt5_orders',
  'mt5_history',
  'mt5_totals',
  'mt5_margin',
  'mt5_profit',
  'mt5_trade_check',
  'mt5_trade_status',
  'mt5_analyze',
  'mt5_size_position',
  'mt5_backtest',
  'mt5_strategy_compare',
  'mt5_monitor_status',
  // metatrader-mcp-server (legacy naming)
  'get_account_info',
  'get_deals',
  'get_orders',
  'get_candles_by_date',
  'get_candles_latest',
  'get_symbol_price',
  'get_all_symbols',
  'get_symbols',
  'get_all_positions',
  'get_positions_by_symbol',
  'get_positions_by_id',
  'get_all_pending_orders',
  'get_pending_orders_by_symbol',
  'get_pending_orders_by_id',
];

/** Tools that change account state or start background work: always confirm. */
export const MT5_ACTION_TOOLS = [
  'mt5_trade_execute',
  'mt5_disconnect',
  'mt5_strategy_run',
  'mt5_monitor_start',
  'mt5_monitor_stop',
  'place_market_order',
  'place_pending_order',
  'modify_position',
  'modify_pending_order',
  'close_position',
  'close_all_positions',
  'cancel_pending_order',
  'cancel_all_pending_orders',
];

export function isActionTool(name: string): boolean {
  return (
    MT5_ACTION_TOOLS.includes(name) ||
    (!MT5_READ_ONLY_TOOLS.includes(name) &&
      /(execute|place|close|cancel|modify|run|start|stop)/i.test(name))
  );
}

/** The preload bridge, or null in browser preview / tests without Electron. */
export function getMt5Api(): Mt5Bridge | null {
  if (isBrowserPreview()) return null;
  const api = (window as unknown as { electron?: { mt5?: Mt5Bridge } }).electron?.mt5;
  return api && typeof api.getState === 'function' ? api : null;
}

export class Mt5ToolError extends Error {
  constructor(
    message: string,
    readonly tool: string,
    readonly response?: Mt5CallResponse
  ) {
    super(message);
    this.name = 'Mt5ToolError';
  }
}

export class Mt5Client {
  constructor(
    private readonly api: Mt5Bridge,
    readonly tools: Mt5ToolInfo[]
  ) {}

  resolve(cap: Mt5Capability): Mt5ToolInfo | null {
    for (const alias of TOOL_ALIASES[cap]) {
      const t = this.tools.find((x) => x.name === alias);
      if (t) return t;
    }
    return null;
  }

  has(cap: Mt5Capability): boolean {
    return this.resolve(cap) !== null;
  }

  tool(name: string): Mt5ToolInfo | null {
    return this.tools.find((t) => t.name === name) ?? null;
  }

  callRaw(name: string, args: Record<string, unknown> = {}, timeoutMs?: number) {
    return this.api.call(name, args, timeoutMs);
  }

  /** Calls the tool for a capability and returns its payload, or throws the real error. */
  async call(
    cap: Mt5Capability,
    args: Record<string, unknown> = {},
    timeoutMs?: number
  ): Promise<unknown> {
    const tool = this.resolve(cap);
    if (!tool)
      throw new Mt5ToolError(`The MT5 MCP server has no "${TOOL_ALIASES[cap][0]}" tool`, cap);
    const res = await this.api.call(tool.name, args, timeoutMs);
    if (!res.ok) throw new Mt5ToolError(res.error || `${tool.name} failed`, tool.name, res);
    return res.data;
  }

  args(cap: Mt5Capability, values: Record<string, unknown>): Record<string, unknown> {
    return mapArgs(this.resolve(cap)?.params ?? [], values);
  }

  async status(): Promise<{ account: AccountSnapshot | null; raw: Record<string, unknown> }> {
    const data = await this.call('status');
    const raw = asRecord(data) ?? {};
    const inner = asRecord(raw.account) ?? asRecord(raw.account_info) ?? {};
    if (raw.connected === false || inner.connected === false) {
      throw new Mt5ToolError(
        str(raw, ['error', 'message', 'last_error', 'detail', 'reason']) ||
          'MetaTrader 5 is not connected (mt5_status: connected = false). Open the terminal and log in.',
        'mt5_status'
      );
    }
    return { account: normaliseAccount(raw), raw: { ...inner, ...raw } };
  }

  async positions(): Promise<Position[]> {
    if (!this.has('positions')) return [];
    return normalisePositions(await this.call('positions'));
  }

  async orders(): Promise<PendingOrder[]> {
    if (!this.has('orders')) return [];
    return normaliseOrders(await this.call('orders'));
  }

  async history(days = 7): Promise<ClosedDeal[]> {
    if (!this.has('history')) return [];
    const now = new Date();
    const from = new Date(now.getTime() - days * 86_400_000);
    const params = this.resolve('history')?.params ?? [];
    const args: Record<string, unknown> = {};
    const pick = (c: string[]) => c.find((x) => params.includes(x));
    const daysKey = pick(['days', 'lookback_days']);
    const fromKey = pick(['from', 'date_from', 'start', 'since', 'from_date', 'start_time']);
    const toKey = pick(['to', 'date_to', 'end', 'until', 'to_date', 'end_time']);
    if (daysKey) args[daysKey] = days;
    if (fromKey) args[fromKey] = from.toISOString().replace(/\.\d{3}Z$/, 'Z');
    if (toKey) args[toKey] = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
    return normaliseDeals(await this.call('history', args));
  }

  async quote(symbol: string): Promise<Quote | null> {
    if (!this.has('quote')) return null;
    return normaliseQuote(symbol, await this.call('quote', this.args('quote', { symbol })));
  }

  async candles(symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]> {
    if (!this.has('candles')) return [];
    return normaliseCandles(
      await this.call('candles', this.args('candles', { symbol, timeframe, count }))
    );
  }

  async analyze(symbol: string, timeframe: Timeframe): Promise<unknown> {
    return this.call('analyze', this.args('analyze', { symbol, timeframe }), 60_000);
  }

  async sizePosition(values: {
    symbol: string;
    side: Side;
    riskPct: number;
    entry: number;
    stop: number;
  }): Promise<{ lots: number | null; raw: unknown }> {
    const raw = await this.call(
      'sizePosition',
      this.args('sizePosition', {
        symbol: values.symbol,
        side: values.side,
        risk: values.riskPct,
        entry: values.entry,
        stop: values.stop,
      })
    );
    const r = asRecord(raw) ?? {};
    const nested = asRecord(r.result) ?? asRecord(r.sizing) ?? {};
    const lots = num({ ...nested, ...r }, ['volume', 'lots', 'lot', 'size', 'position_size'], NaN);
    return { lots: Number.isFinite(lots) ? lots : null, raw };
  }
}

const ARG_CANDIDATES: Record<string, string[]> = {
  symbol: ['symbol', 'symbol_name', 'instrument', 'ticker'],
  timeframe: ['timeframe', 'tf', 'period', 'interval'],
  count: ['count', 'limit', 'bars', 'n', 'num_bars'],
  side: ['side', 'direction', 'order_side'],
  risk: ['risk_percent', 'risk_pct', 'risk', 'risk_percentage'],
  entry: ['entry', 'entry_price', 'price', 'open_price'],
  stop: ['stop', 'stop_price', 'sl', 'stop_loss'],
};

/** Maps semantic values onto the parameter names a tool's schema declares. */
export function mapArgs(
  params: string[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const candidates = ARG_CANDIDATES[key] ?? [key];
    const match = candidates.find((c) => params.includes(c));
    if (match) out[match] = value;
    else if (params.length === 0) out[candidates[0]] = value;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Parsing helpers — MT5 MCP servers return dicts, JSON strings, or CSV tables.
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

export function asRecord(v: unknown): Rec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
}

function num(obj: Rec, keys: string[], fallback = 0): number {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && !Number.isNaN(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  }
  return fallback;
}

function str(obj: Rec, keys: string[], fallback = ''): string {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && typeof v !== 'object' && String(v).trim() !== '')
      return String(v);
  }
  return fallback;
}

export function toTime(v: unknown): number {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (!Number.isNaN(n) && v.trim() !== '') return n < 1e12 ? n * 1000 : n;
    const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v.replace(' ', 'T')}Z`;
    const parsed = Date.parse(iso);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

const ROW_KEYS = [
  'positions',
  'orders',
  'deals',
  'history',
  'bars',
  'candles',
  'rates',
  'ticks',
  'symbols',
  'data',
  'items',
  'rows',
  'result',
];

export function asRows(v: unknown): Rec[] {
  if (Array.isArray(v)) return v.filter((r): r is Rec => Boolean(asRecord(r)));
  const rec = asRecord(v);
  if (!rec) return [];
  for (const key of ROW_KEYS) {
    if (Array.isArray(rec[key])) return asRows(rec[key]);
  }
  for (const key of ROW_KEYS) {
    const inner = asRecord(rec[key]);
    if (inner) {
      const rows = asRows(inner);
      if (rows.length) return rows;
    }
  }
  // Column-oriented dataframe JSON: { time: {0: …}, open: {0: …} }
  const cols = Object.keys(rec);
  if (cols.length > 1 && cols.every((c) => asRecord(rec[c]))) {
    const idx = Object.keys(rec[cols[0]] as Rec);
    return idx.map((i) => Object.fromEntries(cols.map((c) => [c, (rec[c] as Rec)[i]])));
  }
  return [];
}

function sideOf(v: unknown): Side {
  return v === 1 || /sell|short/i.test(String(v ?? '')) ? 'sell' : 'buy';
}

export function normaliseAccount(raw: unknown): AccountSnapshot | null {
  const top = asRecord(raw);
  if (!top) return null;
  const r: Rec = {
    ...(asRecord(top.account_info) ?? {}),
    ...(asRecord(top.account) ?? {}),
    ...top,
  };
  const tradeModeRaw = r.trade_mode ?? r.account_type ?? r.tradeMode ?? r.account_trade_mode;
  const tradeMode =
    typeof tradeModeRaw === 'number'
      ? (['demo', 'contest', 'real'][tradeModeRaw] ?? String(tradeModeRaw))
      : String(tradeModeRaw ?? 'unknown')
          .toLowerCase()
          .replace(/^account_trade_mode_/, '');
  const marginLevelRaw = r.margin_level ?? r.marginLevel;
  const marginLevel =
    marginLevelRaw === undefined || marginLevelRaw === null
      ? null
      : num({ v: marginLevelRaw }, ['v'], NaN);
  const equity = num(r, ['equity']);
  const balance = num(r, ['balance']);
  return {
    login: str(r, ['login', 'account', 'account_id', 'number']),
    server: str(r, ['server', 'broker_server']),
    tradeMode,
    currency: str(r, ['currency', 'account_currency'], 'USD'),
    leverage: num(r, ['leverage'], 0),
    balance,
    equity,
    margin: num(r, ['margin', 'used_margin', 'margin_used']),
    freeMargin: num(r, ['margin_free', 'free_margin', 'freeMargin']),
    marginLevel:
      marginLevel !== null && Number.isFinite(marginLevel) && marginLevel > 0 ? marginLevel : null,
    profit: num(
      r,
      ['profit', 'floating_profit', 'floating_pnl'],
      equity && balance ? equity - balance : 0
    ),
  };
}

export function normalisePositions(raw: unknown): Position[] {
  return asRows(raw).map((r) => {
    const sl = num(r, ['sl', 'stop_loss', 'stopLoss'], 0);
    const tp = num(r, ['tp', 'take_profit', 'takeProfit'], 0);
    return {
      ticket: str(r, ['ticket', 'position', 'position_id', 'id', 'identifier']),
      symbol: str(r, ['symbol'], '?'),
      side: sideOf(r.type ?? r.side ?? r.direction),
      volume: num(r, ['volume', 'lots', 'size']),
      openPrice: num(r, ['price_open', 'open_price', 'openPrice', 'entry_price']),
      currentPrice: num(r, ['price_current', 'current_price', 'currentPrice']),
      stopLoss: sl > 0 ? sl : null,
      takeProfit: tp > 0 ? tp : null,
      profit: num(r, ['profit', 'pnl']),
      swap: num(r, ['swap']),
      openTime: toTime(r.time ?? r.open_time ?? r.time_open ?? r.time_setup),
      comment: str(r, ['comment']) || undefined,
    };
  });
}

const ORDER_TYPES = [
  'buy',
  'sell',
  'buy_limit',
  'sell_limit',
  'buy_stop',
  'sell_stop',
  'buy_stop_limit',
  'sell_stop_limit',
];

export function normaliseOrders(raw: unknown): PendingOrder[] {
  return asRows(raw).map((r) => {
    const typeRaw = r.type ?? r.order_type ?? r.kind;
    const type =
      typeof typeRaw === 'number'
        ? (ORDER_TYPES[typeRaw] ?? String(typeRaw))
        : String(typeRaw ?? '')
            .toLowerCase()
            .replace(/^order_type_/, '');
    const sl = num(r, ['sl', 'stop_loss'], 0);
    const tp = num(r, ['tp', 'take_profit'], 0);
    return {
      ticket: str(r, ['ticket', 'order', 'order_ticket', 'id']),
      symbol: str(r, ['symbol'], '?'),
      type: type || 'pending',
      side: sideOf(r.side ?? type),
      volume: num(r, ['volume_current', 'volume', 'volume_initial', 'lots']),
      price: num(r, ['price_open', 'price', 'open_price']),
      stopLoss: sl > 0 ? sl : null,
      takeProfit: tp > 0 ? tp : null,
      time: toTime(r.time_setup ?? r.time ?? r.created),
      comment: str(r, ['comment']) || undefined,
    };
  });
}

export function normaliseDeals(raw: unknown): ClosedDeal[] {
  return asRows(raw)
    .map((r) => {
      const entryRaw = r.entry ?? r.deal_entry;
      const entry =
        typeof entryRaw === 'number'
          ? (['in', 'out', 'inout', 'out_by'][entryRaw] ?? String(entryRaw))
          : String(entryRaw ?? 'unknown')
              .toLowerCase()
              .replace(/^deal_entry_/, '');
      return {
        ticket: str(r, ['ticket', 'deal', 'deal_ticket', 'id']),
        order: str(r, ['order', 'order_ticket']),
        positionId: str(r, ['position_id', 'position']),
        symbol: str(r, ['symbol'], ''),
        side: sideOf(r.type ?? r.side),
        entry,
        volume: num(r, ['volume', 'lots']),
        price: num(r, ['price', 'price_open']),
        profit: num(r, ['profit', 'pnl']),
        commission: num(r, ['commission']),
        swap: num(r, ['swap']),
        time: toTime(r.time ?? r.time_done ?? r.close_time),
        comment: str(r, ['comment']) || undefined,
      };
    })
    .filter((d) => d.symbol !== '')
    .sort((a, b) => b.time - a.time);
}

export function normaliseQuote(symbol: string, raw: unknown): Quote | null {
  const top = asRecord(raw);
  if (!top) return null;
  const r: Rec = { ...(asRecord(top.tick) ?? {}), ...(asRecord(top.quote) ?? {}), ...top };
  const bid = num(r, ['bid', 'Bid']);
  const ask = num(r, ['ask', 'Ask'], bid);
  if (!bid && !ask) return null;
  return {
    symbol: str(r, ['symbol'], symbol),
    bid,
    ask,
    time: toTime(r.time_msc ?? r.time ?? Date.now()),
  };
}

export function normaliseCandles(raw: unknown): Candle[] {
  return asRows(raw)
    .map((r) => ({
      time: toTime(r.time ?? r.datetime ?? r.date ?? r.timestamp ?? r.open_time),
      open: num(r, ['open', 'Open', 'o']),
      high: num(r, ['high', 'High', 'h']),
      low: num(r, ['low', 'Low', 'l']),
      close: num(r, ['close', 'Close', 'c']),
      volume: num(r, ['tick_volume', 'volume', 'real_volume', 'Volume', 'v']),
    }))
    .filter((c) => c.open > 0 && c.high > 0)
    .sort((a, b) => a.time - b.time);
}

export interface Metric {
  label: string;
  value: string;
}

/** Flattens an analysis payload into short label/value pairs for display. */
export function flattenMetrics(raw: unknown, limit = 16): Metric[] {
  const out: Metric[] = [];
  const skip = /^(symbol|timeframe|time|timestamp|bars|count|request_id|server|login)$/i;
  const walk = (v: unknown, prefix: string, depth: number) => {
    if (out.length >= limit || depth > 3) return;
    if (typeof v === 'number') {
      out.push({
        label: prefix,
        value:
          Math.abs(v) >= 100 ? v.toFixed(2) : v.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''),
      });
    } else if (typeof v === 'string' || typeof v === 'boolean') {
      if (String(v).length <= 40) out.push({ label: prefix, value: String(v) });
    } else if (Array.isArray(v)) {
      if (v.length && typeof v[v.length - 1] === 'number') walk(v[v.length - 1], prefix, depth + 1);
    } else if (asRecord(v)) {
      for (const [k, inner] of Object.entries(v as Rec)) {
        if (skip.test(k)) continue;
        walk(inner, prefix ? `${prefix} ${k}` : k, depth + 1);
      }
    }
  };
  walk(raw, '', 0);
  return out.map((m) => ({ ...m, label: m.label.replace(/_/g, ' ').trim() || 'value' }));
}
