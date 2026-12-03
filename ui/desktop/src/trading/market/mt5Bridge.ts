/**
 * MetaTrader 5 bridge for the dashboard.
 *
 * The dashboard never talks to MT5 directly. It asks the goose backend to call
 * tools on the configured MT5 MCP server (same server the agents use) through
 * `toolsCall_unstable`, inside a dedicated background session. Tool names are
 * resolved by alias so different MT5 MCP servers work without code changes.
 *
 * Only READ tools are used here. Order tools are left to the agents and to the
 * user's explicit actions.
 */
import type { ExtensionConfig } from '../../types/extensions';
import { listMcpAppTools, callMcpAppTool, type McpAppTool } from '../../acp/mcp-apps';
import { createSession } from '../../sessions';
import { acpRenameSession } from '../../acp/sessions';
import { getInitialWorkingDir } from '../../utils/workingDir';
import type { AccountSnapshot, Candle, Position, Quote, Timeframe } from '../types';
import { readStored, writeStored } from '../storage';

export const MT5_DEFAULT_EXTENSION_NAME = 'metatrader5';

const TOOL_ALIASES = {
  account: [
    'get_account_info',
    'account_info',
    'get_account',
    'mt5_account_info',
    'get_account_summary',
  ],
  positions: [
    'get_all_positions',
    'positions_get',
    'get_positions',
    'get_open_positions',
    'list_positions',
  ],
  quote: [
    'get_symbol_price',
    'symbol_info_tick',
    'get_tick',
    'get_price',
    'get_quote',
    'get_symbol_tick',
  ],
  candles: [
    'get_candles_latest',
    'copy_rates_from_pos',
    'get_candles',
    'get_rates',
    'get_ohlc',
    'get_bars',
  ],
} as const;

type Capability = keyof typeof TOOL_ALIASES;

/** Tools that only read state — used to build read-only allowlists for analyst agents. */
export const MT5_READ_ONLY_TOOLS = [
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

interface ResolvedTool {
  /** Tool name without the `<extension>__` prefix. */
  name: string;
  parameters: string[];
}

const SESSION_KEY = 'mt5.feedSession';

export class Mt5Bridge {
  private sessionId: string | null = null;
  private tools: Partial<Record<Capability, ResolvedTool>> = {};
  private allTools: McpAppTool[] = [];

  constructor(private readonly extension: ExtensionConfig) {}

  get extensionName(): string {
    return this.extension.name;
  }

  get availableToolNames(): string[] {
    return this.allTools.map((t) => stripPrefix(t.name, this.extension.name));
  }

  async connect(): Promise<void> {
    const cached = readStored<string | null>(SESSION_KEY, null);
    if (cached && (await this.tryLoadTools(cached))) {
      this.sessionId = cached;
      return;
    }
    const session = await createSession(getInitialWorkingDir(), {
      extensionConfigs: [this.extension],
    });
    try {
      await acpRenameSession(session.id, 'MT5 dashboard feed (background)');
    } catch {
      /* cosmetic only */
    }
    if (!(await this.tryLoadTools(session.id))) {
      throw new Error(
        `The "${this.extension.name}" MCP server started but exposes no recognised MT5 tools. ` +
          'Check the server logs and that the MetaTrader 5 terminal is running and logged in.'
      );
    }
    this.sessionId = session.id;
    writeStored(SESSION_KEY, session.id);
  }

  private async tryLoadTools(sessionId: string): Promise<boolean> {
    try {
      const tools = await listMcpAppTools(sessionId, this.extension.name);
      if (tools.length === 0) return false;
      this.allTools = tools;
      this.tools = {};
      for (const cap of Object.keys(TOOL_ALIASES) as Capability[]) {
        for (const alias of TOOL_ALIASES[cap]) {
          const match = tools.find((t) => stripPrefix(t.name, this.extension.name) === alias);
          if (match) {
            this.tools[cap] = { name: alias, parameters: match.parameters ?? [] };
            break;
          }
        }
      }
      return Object.keys(this.tools).length > 0;
    } catch {
      return false;
    }
  }

  has(cap: Capability): boolean {
    return Boolean(this.tools[cap]);
  }

  private async call(cap: Capability, args: Record<string, unknown> = {}): Promise<unknown> {
    const tool = this.tools[cap];
    if (!tool || !this.sessionId) throw new Error(`MT5 MCP does not provide a "${cap}" tool`);
    const result = await callMcpAppTool(this.sessionId, this.extension.name, tool.name, args);
    const text = (result.content || [])
      .map((c) => ((c as { type?: string }).type === 'text' ? (c as { text: string }).text : ''))
      .join('\n')
      .trim();
    if (result.isError) throw new Error(text || `MT5 tool ${tool.name} failed`);
    const structured = result.structuredContent as Record<string, unknown> | undefined;
    if (structured && Object.keys(structured).length > 0) {
      return 'result' in structured ? structured.result : structured;
    }
    return parseLoose(text);
  }

  private argsFor(
    cap: Capability,
    values: { symbol?: string; timeframe?: string; count?: number }
  ) {
    const params = this.tools[cap]?.parameters ?? [];
    const args: Record<string, unknown> = {};
    const pick = (candidates: string[]) =>
      candidates.find((c) => params.includes(c)) ?? candidates[0];
    if (values.symbol !== undefined)
      args[pick(['symbol_name', 'symbol', 'instrument', 'ticker'])] = values.symbol;
    if (values.timeframe !== undefined)
      args[pick(['timeframe', 'tf', 'period', 'interval'])] = values.timeframe;
    if (values.count !== undefined)
      args[pick(['count', 'n', 'bars', 'limit', 'num_bars'])] = values.count;
    return args;
  }

  async account(): Promise<AccountSnapshot | null> {
    if (!this.has('account')) return null;
    return normaliseAccount(await this.call('account'));
  }

  async positions(): Promise<Position[]> {
    if (!this.has('positions')) return [];
    return normalisePositions(await this.call('positions'));
  }

  async quote(symbol: string): Promise<Quote | null> {
    if (!this.has('quote')) return null;
    return normaliseQuote(symbol, await this.call('quote', this.argsFor('quote', { symbol })));
  }

  async candles(symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]> {
    if (!this.has('candles')) return [];
    return normaliseCandles(
      await this.call('candles', this.argsFor('candles', { symbol, timeframe, count }))
    );
  }
}

// ---------------------------------------------------------------------------
// Parsing helpers — MT5 MCP servers return dicts, JSON strings, or CSV tables.
// ---------------------------------------------------------------------------

function stripPrefix(name: string, ext: string): string {
  const prefix = `${ext}__`;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

export function parseLoose(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    /* not JSON */
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2 && lines[0].includes(',')) {
    const headers = lines[0].split(',').map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const cells = line.split(',');
      const row: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        const raw = (cells[i] ?? '').trim();
        const n = Number(raw);
        row[h || `col${i}`] = raw !== '' && !Number.isNaN(n) ? n : raw;
      });
      return row;
    });
  }
  return text;
}

type Rec = Record<string, unknown>;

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
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v);
  }
  return fallback;
}

function toTime(v: unknown): number {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (!Number.isNaN(n) && v.trim() !== '') return n < 1e12 ? n * 1000 : n;
    const parsed = Date.parse(v.includes('T') || v.endsWith('Z') ? v : `${v.replace(' ', 'T')}Z`);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function asRecord(v: unknown): Rec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
}

function asRows(v: unknown): Rec[] {
  if (Array.isArray(v)) return v.filter((r): r is Rec => Boolean(asRecord(r)));
  const rec = asRecord(v);
  if (!rec) return [];
  for (const key of ['positions', 'data', 'items', 'rows', 'candles', 'rates', 'result']) {
    if (Array.isArray(rec[key])) return asRows(rec[key]);
  }
  // Column-oriented dataframe JSON: { time: {0: …}, open: {0: …} }
  const cols = Object.keys(rec);
  if (cols.length > 0 && cols.every((c) => asRecord(rec[c]))) {
    const idx = Object.keys(rec[cols[0]] as Rec);
    return idx.map((i) => Object.fromEntries(cols.map((c) => [c, (rec[c] as Rec)[i]])));
  }
  return [];
}

export function normaliseAccount(raw: unknown): AccountSnapshot | null {
  const r = asRecord(raw);
  if (!r) return null;
  const tradeModeRaw = r.trade_mode ?? r.account_type ?? r.tradeMode ?? r.type;
  const tradeMode =
    typeof tradeModeRaw === 'number'
      ? (['demo', 'contest', 'real'][tradeModeRaw] ?? String(tradeModeRaw))
      : String(tradeModeRaw ?? 'unknown').toLowerCase();
  return {
    login: str(r, ['login', 'account', 'account_id', 'number']),
    server: str(r, ['server', 'broker_server']),
    tradeMode,
    currency: str(r, ['currency', 'account_currency'], 'USD'),
    leverage: num(r, ['leverage'], 0),
    balance: num(r, ['balance']),
    equity: num(r, ['equity']),
    margin: num(r, ['margin', 'used_margin']),
    freeMargin: num(r, ['margin_free', 'free_margin', 'freeMargin']),
    marginLevel: r.margin_level !== undefined ? num(r, ['margin_level']) : null,
    profit: num(r, ['profit', 'floating_profit']),
  };
}

export function normalisePositions(raw: unknown): Position[] {
  return asRows(raw).map((r) => {
    const typeRaw = r.type ?? r.side ?? r.direction;
    const side: Position['side'] =
      typeRaw === 1 || /sell|short/i.test(String(typeRaw ?? '')) ? 'sell' : 'buy';
    const sl = num(r, ['sl', 'stop_loss', 'stopLoss'], 0);
    const tp = num(r, ['tp', 'take_profit', 'takeProfit'], 0);
    return {
      ticket: str(r, ['ticket', 'id', 'position', 'identifier']),
      symbol: str(r, ['symbol'], '?'),
      side,
      volume: num(r, ['volume', 'lots', 'size']),
      openPrice: num(r, ['price_open', 'open_price', 'openPrice', 'entry_price']),
      currentPrice: num(r, ['price_current', 'current_price', 'currentPrice']),
      stopLoss: sl > 0 ? sl : null,
      takeProfit: tp > 0 ? tp : null,
      profit: num(r, ['profit', 'pnl']),
      swap: num(r, ['swap']),
      openTime: toTime(r.time ?? r.open_time ?? r.time_open),
      comment: str(r, ['comment']) || undefined,
    };
  });
}

export function normaliseQuote(symbol: string, raw: unknown): Quote | null {
  const r = asRecord(raw);
  if (!r) return null;
  const bid = num(r, ['bid', 'Bid']);
  const ask = num(r, ['ask', 'Ask'], bid);
  if (!bid && !ask) return null;
  return { symbol, bid, ask, time: toTime(r.time ?? r.time_msc ?? Date.now()) };
}

export function normaliseCandles(raw: unknown): Candle[] {
  return asRows(raw)
    .map((r) => ({
      time: toTime(r.time ?? r.datetime ?? r.date ?? r.timestamp),
      open: num(r, ['open', 'Open']),
      high: num(r, ['high', 'High']),
      low: num(r, ['low', 'Low']),
      close: num(r, ['close', 'Close']),
      volume: num(r, ['tick_volume', 'volume', 'real_volume', 'Volume']),
    }))
    .filter((c) => c.open > 0 && c.high > 0)
    .sort((a, b) => a.time - b.time);
}
