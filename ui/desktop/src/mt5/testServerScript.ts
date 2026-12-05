/**
 * Test-only stdio MCP server (plain Node, newline-delimited JSON-RPC) that answers with the
 * shapes metatrader5-local-mcp uses. Written to a temp file by the unit tests; never bundled.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = String.raw`
const readline = require('node:readline');
const mode = process.env.FAKE_MODE || 'ok';
if (mode === 'crash') {
  process.stderr.write('Traceback (most recent call last):\nRuntimeError: MetaTrader5 initialize() failed: (-6, Terminal: Authorization failed)\n');
  process.exit(3);
}
process.stderr.write('fake mt5 server starting\n');
const tools = [
  { name: 'mt5_status', description: 'Status', inputSchema: { type: 'object', properties: {} } },
  { name: 'mt5_quote', description: 'Quote', inputSchema: { type: 'object', properties: { symbol: { type: 'string' } }, required: ['symbol'] } },
  { name: 'mt5_bars', description: 'Bars', inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, timeframe: { type: 'string' }, count: { type: 'integer', default: 100 } }, required: ['symbol', 'timeframe'] } },
  { name: 'mt5_positions', description: 'Positions', inputSchema: { type: 'object', properties: {} } },
  { name: 'mt5_trade_check', description: 'Check', inputSchema: { type: 'object', properties: { request: { $ref: '#/$defs/TradeRequest' } }, required: ['request'], $defs: { TradeRequest: { type: 'object', properties: { action: { type: 'string' }, symbol: { type: 'string' }, side: { type: 'string' }, volume: { type: 'number' }, sl: { type: 'number' }, tp: { type: 'number' }, position: { type: 'integer' } } } } } },
  { name: 'mt5_slow', description: 'Never answers', inputSchema: { type: 'object', properties: {} } },
];
let calls = 0;
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function text(obj) { return { content: [{ type: 'text', text: JSON.stringify(obj) }] }; }
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.id === undefined) return;
  if (msg.method === 'initialize') {
    // Exercise server -> client requests during the handshake.
    send({ jsonrpc: '2.0', id: 'srv-1', method: 'ping' });
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'metatrader5-local-mcp', version: '0.9.0' } } });
    return;
  }
  if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools } });
    return;
  }
  if (msg.method === 'tools/call') {
    calls += 1;
    const { name, arguments: args } = msg.params;
    let result;
    if (name === 'mt5_status') {
      result = mode === 'terminal-down'
        ? text({ connected: false, error: 'MetaTrader 5 terminal is not running' })
        : { content: [{ type: 'text', text: 'ok' }], structuredContent: { connected: true, login: 6425457, server: 'Headway-Demo', balance: 1000, equity: 1012.5, margin_free: 990, margin_level: 4500, currency: 'USD', calls: calls, env_login: process.env.MT5_LOGIN || null, env_password: process.env.MT5_PASSWORD ? 'set' : null, trade_mode: process.env.MT5_TRADE_MODE || null } };
    } else if (name === 'mt5_quote') {
      if (args.symbol === 'NOPE') result = { isError: true, content: [{ type: 'text', text: 'Unknown symbol NOPE' }] };
      else result = text({ symbol: args.symbol, bid: 2650.1, ask: 2650.3, spread: 20, time: '2026-11-30T10:00:00Z' });
    } else if (name === 'mt5_bars') {
      result = text({ symbol: args.symbol, timeframe: args.timeframe, bars: [
        { time: '2026-11-30T10:00:00Z', open: 2649, high: 2652, low: 2648, close: 2651, tick_volume: 120 },
        { time: '2026-11-30T10:15:00Z', open: 2651, high: 2653, low: 2650, close: 2650.5, tick_volume: 98 }
      ], next_position: 2 });
    } else if (name === 'mt5_positions') {
      result = text({ positions: [] });
    } else if (name === 'mt5_trade_check') {
      result = text({ ok: true, status: 'valid', retcode: 0, request: args.request });
    } else if (name === 'mt5_slow') {
      return;
    } else {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool: ' + name } });
      return;
    }
    send({ jsonrpc: '2.0', id: msg.id, result });
    return;
  }
  send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
});
`;

export function writeTestServer(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-mt5-'));
  const file = path.join(dir, 'server.cjs');
  fs.writeFileSync(file, SCRIPT);
  return file;
}
