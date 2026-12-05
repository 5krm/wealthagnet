import { describe, expect, it, vi } from 'vitest';
import type { Mt5Bridge, Mt5CallResponse, Mt5ToolInfo } from '../../mt5/types';
import {
  Mt5Client,
  flattenMetrics,
  mapArgs,
  normaliseAccount,
  normaliseCandles,
  normaliseDeals,
  normaliseOrders,
  normalisePositions,
  normaliseQuote,
} from './mt5Bridge';
import {
  buildRequest,
  checkTrade,
  executeTrade,
  expectedAccount,
  interpretTrade,
  newRequestId,
  requestFields,
} from './mt5Trading';

const tool = (name: string, inputSchema: Record<string, unknown> = {}): Mt5ToolInfo => {
  const props = (inputSchema.properties ?? {}) as Record<string, unknown>;
  return {
    name,
    description: '',
    inputSchema,
    params: Object.keys(props),
    required: (inputSchema.required as string[]) ?? [],
  };
};

const tradeSchema = {
  type: 'object',
  properties: { request: { $ref: '#/$defs/TradeRequest' } },
  required: ['request'],
  $defs: {
    TradeRequest: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        symbol: { type: 'string' },
        side: { type: 'string' },
        volume: { type: 'number' },
        sl: { type: 'number' },
        tp: { type: 'number' },
        position: { type: 'integer' },
        order: { type: 'integer' },
        price: { type: 'number' },
      },
    },
  },
};

function fakeApi(handler: (tool: string, args: Record<string, unknown>) => Mt5CallResponse) {
  const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  const api = {
    call: vi.fn(async (t: string, args: Record<string, unknown> = {}) => {
      calls.push({ tool: t, args });
      return handler(t, args);
    }),
  } as unknown as Mt5Bridge;
  return { api, calls };
}

const ok = (data: unknown): Mt5CallResponse => ({ ok: true, data, text: '', durationMs: 1 });

describe('MT5 normalisers (metatrader5-local-mcp shapes)', () => {
  it('reads mt5_status', () => {
    const a = normaliseAccount({
      connected: true,
      login: 6425457,
      server: 'Headway-Demo',
      balance: 1000,
      equity: 1012.5,
      margin_free: 990,
      margin_level: 4500,
      trade_mode: 'demo',
      currency: 'USD',
    });
    expect(a).toMatchObject({
      login: '6425457',
      server: 'Headway-Demo',
      balance: 1000,
      equity: 1012.5,
      freeMargin: 990,
      marginLevel: 4500,
      tradeMode: 'demo',
      profit: 12.5,
    });
    expect(normaliseAccount({ account: { login: 1, balance: 5 }, connected: true })?.balance).toBe(
      5
    );
  });

  it('reads mt5_bars with ISO 8601 times and next_position', () => {
    const c = normaliseCandles({
      bars: [
        { time: '2026-11-30T10:15:00Z', open: 2, high: 3, low: 1, close: 2.5, tick_volume: 9 },
        { time: '2026-11-30T10:00:00Z', open: 1, high: 2, low: 0.5, close: 2, tick_volume: 7 },
      ],
      next_position: 2,
    });
    expect(c.map((x) => new Date(x.time).toISOString())).toEqual([
      '2026-11-30T10:00:00.000Z',
      '2026-11-30T10:15:00.000Z',
    ]);
    expect(c[0].volume).toBe(7);
  });

  it('reads quotes, positions, orders and deals', () => {
    expect(normaliseQuote('XAUUSD', { bid: 2650.1, ask: 2650.3, spread: 20 })).toMatchObject({
      bid: 2650.1,
      ask: 2650.3,
    });
    expect(normaliseQuote('X', { tick: { bid: 1, ask: 2 } })?.ask).toBe(2);
    const p = normalisePositions({
      positions: [{ ticket: 7, symbol: 'XAUUSD', type: 'sell', volume: 0.1, price_open: 2, sl: 0 }],
    });
    expect(p[0]).toMatchObject({ ticket: '7', side: 'sell', stopLoss: null });
    const o = normaliseOrders({
      orders: [{ ticket: 9, symbol: 'XAUUSD', type: 2, price_open: 2600 }],
    });
    expect(o[0]).toMatchObject({ type: 'buy_limit', side: 'buy', price: 2600 });
    const d = normaliseDeals({
      deals: [
        { ticket: 1, symbol: 'XAUUSD', entry: 0, type: 0, profit: 0, time: 1 },
        { ticket: 2, symbol: 'XAUUSD', entry: 1, type: 1, profit: 12, position_id: 5, time: 2 },
      ],
    });
    expect(d[0]).toMatchObject({ ticket: '2', entry: 'out', positionId: '5', profit: 12 });
  });

  it('maps semantic args onto schema names and flattens analysis', () => {
    expect(
      mapArgs(['symbol_name', 'tf', 'limit'], { symbol: 'X', timeframe: 'M5', count: 5 })
    ).toEqual({
      symbol_name: 'X',
      tf: 'M5',
      limit: 5,
    });
    expect(mapArgs(['symbol'], { symbol: 'X', timeframe: 'M5' })).toEqual({ symbol: 'X' });
    const m = flattenMetrics({
      symbol: 'XAUUSD',
      rsi: 55.123456,
      ema: { fast: 2650.5, slow: 2648 },
    });
    expect(m).toEqual([
      { label: 'rsi', value: '55.1235' },
      { label: 'ema fast', value: '2650.50' },
      { label: 'ema slow', value: '2648.00' },
    ]);
  });
});

describe('Mt5Client', () => {
  it('throws the server error when mt5_status reports connected = false', async () => {
    const { api } = fakeApi(() =>
      ok({ connected: false, error: 'MetaTrader 5 terminal is not running' })
    );
    const client = new Mt5Client(api, [tool('mt5_status')]);
    await expect(client.status()).rejects.toThrow('MetaTrader 5 terminal is not running');
  });

  it('prefers mt5_* tools over legacy names', async () => {
    const { api, calls } = fakeApi(() => ok({ bid: 1, ask: 2 }));
    const client = new Mt5Client(api, [
      tool('get_symbol_price', { properties: { symbol_name: {} } }),
      tool('mt5_quote', { properties: { symbol: {} } }),
    ]);
    await client.quote('XAUUSD');
    expect(calls[0]).toEqual({ tool: 'mt5_quote', args: { symbol: 'XAUUSD' } });
  });
});

describe('trade flow', () => {
  it('resolves $ref request schemas and builds requests with the server field names', () => {
    const { wrap, fields } = requestFields(tool('mt5_trade_check', tradeSchema));
    expect(wrap).toBe(true);
    expect(fields).toContain('position');
    expect(
      buildRequest({ action: 'close_position', position: '123', volume: 0.01 }, fields)
    ).toEqual({ action: 'close_position', position: 123, volume: 0.01 });
    expect(buildRequest({ action: 'cancel_order', order: '55' }, fields)).toEqual({
      action: 'cancel_order',
      order: 55,
    });
    expect(
      buildRequest({ action: 'modify_position', position: '1', sl: null, tp: 2700 }, fields)
    ).toEqual({ action: 'modify_position', position: 1, tp: 2700, sl: 0 });
  });

  it('interprets check / execute payloads', () => {
    expect(interpretTrade({ ok: true, status: 'valid' }).state).toBe('ok');
    expect(interpretTrade({ status: 'submitting' }).state).toBe('pending');
    expect(interpretTrade({ retcode: 10009, order: 77 })).toMatchObject({
      state: 'ok',
      order: '77',
    });
    expect(interpretTrade({ retcode: 10019, comment: 'No money' })).toMatchObject({
      state: 'failed',
      message: 'No money',
    });
    expect(interpretTrade({ ok: false, error: 'read_only mode' }).state).toBe('failed');
  });

  it('makes RFC 4122 v4 request ids', () => {
    const id = newRequestId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newRequestId()).not.toBe(id);
  });

  it('checks, executes with expected_login/server + request_id, then polls mt5_trade_status', async () => {
    let polls = 0;
    const { api, calls } = fakeApi((t) => {
      if (t === 'mt5_trade_check') return ok({ ok: true, status: 'valid' });
      if (t === 'mt5_trade_execute') return ok({ status: 'submitting' });
      if (t === 'mt5_trade_status') {
        polls += 1;
        return ok(polls < 2 ? { status: 'unknown' } : { status: 'filled', order: 991, deal: 992 });
      }
      return ok(null);
    });
    const client = new Mt5Client(api, [
      tool('mt5_trade_check', tradeSchema),
      tool('mt5_trade_execute', {
        ...tradeSchema,
        properties: {
          ...tradeSchema.properties,
          expected_login: {},
          expected_server: {},
          request_id: {},
        },
      }),
      tool('mt5_trade_status', { properties: { request_id: {} } }),
    ]);
    const intent = {
      action: 'market' as const,
      symbol: 'XAUUSD',
      side: 'buy' as const,
      volume: 0.01,
      sl: 2640,
      tp: 2670,
    };
    const check = await checkTrade(client, intent);
    expect(check.state).toBe('ok');
    expect(calls[0].args).toEqual({
      request: {
        action: 'market',
        symbol: 'XAUUSD',
        side: 'buy',
        volume: 0.01,
        sl: 2640,
        tp: 2670,
      },
    });

    const expected = expectedAccount({ login: 6425457, server: 'Headway-Demo' })!;
    const outcome = await executeTrade(client, intent, expected, {
      requestId: 'b3f1c1de-1111-4222-8333-444455556666',
      sleep: async () => undefined,
    });
    expect(outcome).toMatchObject({ state: 'ok', status: 'filled', order: '991', deal: '992' });
    const exec = calls.find((c) => c.tool === 'mt5_trade_execute')!;
    expect(exec.args).toMatchObject({
      expected_login: 6425457,
      expected_server: 'Headway-Demo',
      request_id: 'b3f1c1de-1111-4222-8333-444455556666',
    });
    const statusCalls = calls.filter((c) => c.tool === 'mt5_trade_status');
    expect(statusCalls).toHaveLength(2);
    expect(statusCalls[0].args).toEqual({ request_id: 'b3f1c1de-1111-4222-8333-444455556666' });
  });

  it('asks mt5_trade_status after a transport error instead of resending', async () => {
    const { api, calls } = fakeApi((t) => {
      if (t === 'mt5_trade_execute')
        return { ok: false, data: null, text: '', error: 'request timed out', durationMs: 1 };
      return ok({ status: 'rejected', message: 'Market closed' });
    });
    const client = new Mt5Client(api, [
      tool('mt5_trade_execute', tradeSchema),
      tool('mt5_trade_status'),
    ]);
    const outcome = await executeTrade(
      client,
      { action: 'market', symbol: 'XAUUSD', side: 'sell', volume: 0.01 },
      { login: 1, server: 's' },
      { sleep: async () => undefined }
    );
    expect(outcome).toMatchObject({ state: 'failed', message: 'Market closed' });
    expect(calls.filter((c) => c.tool === 'mt5_trade_execute')).toHaveLength(1);
  });

  it('treats an explicit tool error as a definite failure', async () => {
    const { api, calls } = fakeApi(() => ({
      ok: false,
      data: 'Trade mode read_only: orders are disabled',
      text: 'Trade mode read_only: orders are disabled',
      error: 'Trade mode read_only: orders are disabled',
      durationMs: 1,
    }));
    const client = new Mt5Client(api, [
      tool('mt5_trade_execute', tradeSchema),
      tool('mt5_trade_status'),
    ]);
    const outcome = await executeTrade(
      client,
      { action: 'market', symbol: 'XAUUSD', side: 'buy', volume: 0.01 },
      { login: 1, server: 's' },
      { sleep: async () => undefined }
    );
    expect(outcome.state).toBe('failed');
    expect(outcome.message).toMatch(/read_only/);
    expect(calls.some((c) => c.tool === 'mt5_trade_status')).toBe(false);
  });
});
