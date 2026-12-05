/**
 * Real order flow for metatrader5-local-mcp:
 *   mt5_trade_check  →  (user confirms)  →  mt5_trade_execute(expected_login, expected_server,
 *   request_id = fresh UUID)  →  mt5_trade_status(request_id) while the result is
 *   `unknown` / `submitting`.
 * The server enforces idempotency on request_id, so a retry with the same id never
 * opens a second position.
 */
import type { Mt5ToolInfo } from '../../mt5/types';
import type { Side } from '../types';
import { asRecord, type Mt5Client } from './mt5Bridge';

export type TradeAction =
  | 'market'
  | 'pending'
  | 'modify_order'
  | 'cancel_order'
  | 'modify_position'
  | 'close_position'
  | 'close_by';

export interface TradeIntent {
  action: TradeAction;
  symbol?: string;
  side?: Side;
  volume?: number;
  /** Pending order price. */
  price?: number;
  /** limit | stop | stop_limit for pending orders. */
  orderType?: string;
  sl?: number | null;
  tp?: number | null;
  /** Position ticket for modify_position / close_position / close_by. */
  position?: string;
  /** Opposite position ticket for close_by. */
  positionBy?: string;
  /** Order ticket for modify_order / cancel_order. */
  order?: string;
  deviation?: number;
  comment?: string;
}

const FIELD_CANDIDATES: Record<keyof Omit<TradeIntent, 'action'>, string[]> = {
  symbol: ['symbol'],
  side: ['side', 'direction', 'order_side'],
  volume: ['volume', 'lots', 'lot'],
  price: ['price', 'entry_price', 'open_price'],
  orderType: ['order_type', 'pending_type', 'type', 'kind'],
  sl: ['sl', 'stop_loss', 'stop'],
  tp: ['tp', 'take_profit', 'target'],
  position: ['position', 'position_ticket', 'ticket', 'position_id'],
  positionBy: ['position_by', 'opposite_position', 'by_position', 'close_by'],
  order: ['order', 'order_ticket', 'ticket'],
  deviation: ['deviation', 'slippage', 'max_deviation'],
  comment: ['comment'],
};

const DEFAULT_FIELD: Record<keyof Omit<TradeIntent, 'action'>, string> = {
  symbol: 'symbol',
  side: 'side',
  volume: 'volume',
  price: 'price',
  orderType: 'order_type',
  sl: 'sl',
  tp: 'tp',
  position: 'position',
  positionBy: 'position_by',
  order: 'order',
  deviation: 'deviation',
  comment: 'comment',
};

type Rec = Record<string, unknown>;

function deref(schema: Rec | null, root: Rec): Rec | null {
  if (!schema) return null;
  const ref = schema.$ref;
  if (typeof ref === 'string' && ref.startsWith('#/')) {
    let node: unknown = root;
    for (const part of ref.slice(2).split('/')) node = asRecord(node)?.[part];
    return deref(asRecord(node), root);
  }
  return schema;
}

/** All property names the `request` object of a trade tool accepts (across union variants). */
export function requestFields(tool: Mt5ToolInfo | null): { wrap: boolean; fields: string[] } {
  if (!tool) return { wrap: true, fields: [] };
  const root = tool.inputSchema ?? {};
  const props = asRecord(root.properties) ?? {};
  const requestSchema = deref(asRecord(props.request), root);
  if (!requestSchema) {
    // Flat schema: the request fields live at the top level.
    return { wrap: !tool.params.length, fields: tool.params };
  }
  const fields = new Set<string>();
  const visit = (s: Rec | null, depth: number) => {
    if (!s || depth > 4) return;
    Object.keys(asRecord(s.properties) ?? {}).forEach((k) => fields.add(k));
    for (const key of ['anyOf', 'oneOf', 'allOf']) {
      const list = s[key];
      if (Array.isArray(list)) list.forEach((x) => visit(deref(asRecord(x), root), depth + 1));
    }
  };
  visit(requestSchema, 0);
  return { wrap: true, fields: [...fields] };
}

/** Builds the `request` object with the field names the server's schema uses. */
export function buildRequest(intent: TradeIntent, fields: string[]): Rec {
  const req: Rec = { action: intent.action };
  const pick = (key: keyof typeof FIELD_CANDIDATES) => {
    const candidates =
      key === 'order' && intent.position === undefined
        ? FIELD_CANDIDATES.order
        : key === 'order'
          ? FIELD_CANDIDATES.order.filter((c) => c !== 'ticket')
          : FIELD_CANDIDATES[key];
    return (
      candidates.find((c) => fields.includes(c)) ?? (fields.length ? null : DEFAULT_FIELD[key])
    );
  };
  for (const key of Object.keys(FIELD_CANDIDATES) as Array<keyof typeof FIELD_CANDIDATES>) {
    const value = intent[key];
    if (value === undefined || value === null || value === '') continue;
    const name = pick(key);
    if (!name) continue;
    const isTicket = key === 'position' || key === 'order' || key === 'positionBy';
    req[name] = isTicket && /^\d+$/.test(String(value)) ? Number(value) : value;
  }
  // Explicitly clearing SL/TP on modify uses 0.
  if (intent.action === 'modify_position' || intent.action === 'modify_order') {
    for (const key of ['sl', 'tp'] as const) {
      if (intent[key] === null) {
        const name = pick(key);
        if (name) req[name] = 0;
      }
    }
  }
  return req;
}

export function newRequestId(): string {
  const c = globalThis.crypto as
    { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type TradeState = 'ok' | 'failed' | 'pending';

export interface TradeOutcome {
  state: TradeState;
  /** Status string reported by the server (filled, rejected, unknown, submitting, …). */
  status: string;
  message: string;
  retcode: string;
  order: string;
  deal: string;
  requestId: string;
  raw: unknown;
}

const OK_STATUS =
  /^(ok|success|succeeded|done|filled|executed|placed|completed|accepted|closed|modified|cancell?ed|valid|passed|approved)$/i;
const PENDING_STATUS =
  /^(unknown|submitting|submitted|pending|queued|processing|in_progress|sent)$/i;
const OK_RETCODES = new Set(['0', '10008', '10009', '10010']);

function pickStr(r: Rec, keys: string[]): string {
  for (const k of keys) {
    const v = r[k];
    if (v !== undefined && v !== null && typeof v !== 'object' && String(v) !== '')
      return String(v);
  }
  return '';
}

/** Interprets a trade_check / trade_execute / trade_status payload. */
export function interpretTrade(raw: unknown, requestId = ''): TradeOutcome {
  const top = asRecord(raw) ?? {};
  const r: Rec = {
    ...(asRecord(top.check) ?? {}),
    ...(asRecord(top.result) ?? {}),
    ...(asRecord(top.response) ?? {}),
    ...top,
  };
  const status = pickStr(r, ['status', 'state', 'outcome']);
  const retcode = pickStr(r, ['retcode', 'return_code', 'code']);
  const message =
    pickStr(r, [
      'message',
      'comment',
      'error',
      'detail',
      'reason',
      'retcode_description',
      'description',
    ]) || (typeof raw === 'string' ? raw : '');
  let state: TradeState;
  if (top.ok === false || top.success === false || top.valid === false || top.allowed === false)
    state = 'failed';
  else if (status && PENDING_STATUS.test(status)) state = 'pending';
  else if (status && OK_STATUS.test(status)) state = 'ok';
  else if (retcode) state = OK_RETCODES.has(retcode) ? 'ok' : 'failed';
  else if (top.ok === true || top.success === true || top.valid === true) state = 'ok';
  else if (status) state = 'failed';
  else state = 'ok';
  return {
    state,
    status: status || (state === 'ok' ? 'ok' : state),
    message,
    retcode,
    order: pickStr(r, ['order', 'order_ticket', 'ticket']),
    deal: pickStr(r, ['deal', 'deal_ticket']),
    requestId: pickStr(r, ['request_id']) || requestId,
    raw,
  };
}

export interface ExpectedAccount {
  login: unknown;
  server: unknown;
}

export function expectedAccount(raw: Record<string, unknown> | null): ExpectedAccount | null {
  if (!raw) return null;
  const login = raw.login ?? raw.account ?? raw.account_id;
  const server = raw.server;
  if (login === undefined || login === null || login === '' || !server) return null;
  return { login, server };
}

function tradeArgs(client: Mt5Client, cap: 'tradeCheck' | 'tradeExecute', intent: TradeIntent) {
  const { wrap, fields } = requestFields(client.resolve(cap));
  const request = buildRequest(intent, fields);
  return { wrap, request, args: wrap ? { request } : { ...request } };
}

export async function checkTrade(client: Mt5Client, intent: TradeIntent): Promise<TradeOutcome> {
  if (!client.has('tradeCheck')) {
    throw new Error('The MT5 MCP server has no mt5_trade_check tool — real orders are disabled.');
  }
  const { args } = tradeArgs(client, 'tradeCheck', intent);
  try {
    return interpretTrade(await client.call('tradeCheck', args, 60_000));
  } catch (e) {
    const res = (e as { response?: { data?: unknown } }).response;
    const outcome = interpretTrade(res?.data ?? null);
    return { ...outcome, state: 'failed', message: e instanceof Error ? e.message : String(e) };
  }
}

export interface ExecuteOptions {
  requestId?: string;
  pollIntervalMs?: number;
  maxPolls?: number;
  onProgress?: (outcome: TradeOutcome) => void;
  sleep?: (ms: number) => Promise<void>;
}

export async function executeTrade(
  client: Mt5Client,
  intent: TradeIntent,
  expected: ExpectedAccount,
  opts: ExecuteOptions = {}
): Promise<TradeOutcome> {
  if (!client.has('tradeExecute')) {
    throw new Error('The MT5 MCP server has no mt5_trade_execute tool.');
  }
  const requestId = opts.requestId ?? newRequestId();
  const { wrap, request } = tradeArgs(client, 'tradeExecute', intent);
  const extra = {
    expected_login: expected.login,
    expected_server: expected.server,
    request_id: requestId,
  };
  const args = wrap ? { request, ...extra } : { ...request, ...extra };
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  let outcome: TradeOutcome;
  try {
    outcome = interpretTrade(await client.call('tradeExecute', args, 120_000), requestId);
  } catch (e) {
    // A transport error after sending is ambiguous: ask the server what happened.
    outcome = {
      state: 'pending',
      status: 'unknown',
      message: e instanceof Error ? e.message : String(e),
      retcode: '',
      order: '',
      deal: '',
      requestId,
      raw: null,
    };
    const toolError = (e as { response?: { ok?: boolean; data?: unknown } }).response;
    if (toolError && toolError.ok === false && toolError.data) {
      const parsed = interpretTrade(toolError.data, requestId);
      if (parsed.state !== 'pending') {
        return { ...parsed, state: 'failed', message: outcome.message };
      }
    }
  }
  opts.onProgress?.(outcome);
  const maxPolls = opts.maxPolls ?? 10;
  for (let i = 0; outcome.state === 'pending' && i < maxPolls && client.has('tradeStatus'); i++) {
    await sleep(opts.pollIntervalMs ?? 1500);
    try {
      const res = await client.call('tradeStatus', { request_id: requestId }, 30_000);
      outcome = interpretTrade(res, requestId);
    } catch (e) {
      outcome = { ...outcome, message: e instanceof Error ? e.message : String(e) };
    }
    opts.onProgress?.(outcome);
  }
  return outcome;
}

export function describeIntent(intent: TradeIntent, digits = 2): string {
  const fmt = (n: number | null | undefined) =>
    n === undefined || n === null ? '—' : n.toFixed(digits);
  switch (intent.action) {
    case 'market':
      return `${(intent.side ?? '').toUpperCase()} ${intent.volume} ${intent.symbol} at market · SL ${fmt(intent.sl)} · TP ${fmt(intent.tp)}`;
    case 'pending':
      return `${(intent.side ?? '').toUpperCase()} ${intent.orderType ?? ''} ${intent.volume} ${intent.symbol} @ ${fmt(intent.price)} · SL ${fmt(intent.sl)} · TP ${fmt(intent.tp)}`;
    case 'close_position':
      return `Close position #${intent.position}${intent.volume ? ` (${intent.volume} lot)` : ''}`;
    case 'modify_position':
      return `Modify position #${intent.position}: SL ${fmt(intent.sl)} · TP ${fmt(intent.tp)}`;
    case 'cancel_order':
      return `Cancel pending order #${intent.order}`;
    case 'modify_order':
      return `Modify order #${intent.order}: price ${fmt(intent.price)} · SL ${fmt(intent.sl)} · TP ${fmt(intent.tp)}`;
    case 'close_by':
      return `Close #${intent.position} by #${intent.positionBy}`;
  }
}
