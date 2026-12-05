import { afterEach, describe, expect, it } from 'vitest';
import { McpClient, StdioTransport, describeSpawnError, parseSse } from './mcpClient';
import { parseToolResult } from './result';
import { writeTestServer } from './testServerScript';

const script = writeTestServer();
const open: McpClient[] = [];

function start(env: Record<string, string> = {}, timeoutMs = 5000) {
  const transport = new StdioTransport({
    command: process.execPath,
    args: [script],
    env: { ...(process.env as Record<string, string>), ...env },
  });
  const client = new McpClient(transport, timeoutMs);
  open.push(client);
  return { transport, client };
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
});

describe('McpClient over stdio', () => {
  it('handshakes, lists tools and calls them', async () => {
    const { transport, client } = start();
    await transport.start();
    await client.initialize();
    expect(client.serverInfo.name).toBe('metatrader5-local-mcp');
    const tools = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('mt5_status');
    const status = parseToolResult(await client.callTool('mt5_status', {}));
    expect(status.ok).toBe(true);
    expect(status.data).toMatchObject({ connected: true, login: 6425457, server: 'Headway-Demo' });
    const quote = parseToolResult(await client.callTool('mt5_quote', { symbol: 'XAUUSD' }));
    expect(quote.data).toMatchObject({ bid: 2650.1, ask: 2650.3 });
  });

  it('reports tool errors with the server text, not "Internal error"', async () => {
    const { transport, client } = start();
    await transport.start();
    await client.initialize();
    const res = parseToolResult(await client.callTool('mt5_quote', { symbol: 'NOPE' }));
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Unknown symbol NOPE');
    await expect(client.callTool('mt5_missing', {})).rejects.toThrow('Unknown tool: mt5_missing');
  });

  it('surfaces the stderr traceback when the server dies', async () => {
    const { transport, client } = start({ FAKE_MODE: 'crash' });
    await transport.start();
    await expect(client.initialize()).rejects.toThrow(/Authorization failed/);
    expect(transport.alive).toBe(false);
  });

  it('times out with a clear message', async () => {
    const { transport, client } = start({}, 400);
    await transport.start();
    await client.initialize();
    await expect(client.callTool('mt5_slow', {}, 300)).rejects.toThrow(/timed out/);
  });

  it('explains a missing uv executable', async () => {
    const transport = new StdioTransport({
      command: 'definitely-not-installed-uv-xyz',
      args: [],
      env: process.env as Record<string, string>,
    });
    await expect(transport.start()).rejects.toThrow(/not found/);
    const err = Object.assign(new Error('spawn uv ENOENT'), { code: 'ENOENT' });
    expect(describeSpawnError('uv', err)).toMatch(/Install uv/);
  });
});

describe('parseSse', () => {
  it('extracts JSON-RPC messages from an event stream', () => {
    const text =
      'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n: keep-alive\n\n';
    expect(parseSse(text)).toEqual([{ jsonrpc: '2.0', id: 1, result: { ok: true } }]);
  });
});
