/**
 * Minimal Model Context Protocol client used by the Electron main process to talk to the
 * MetaTrader 5 MCP server directly (no agent session, no AI provider needed).
 *
 * Supports the two transports MT5 servers use in practice:
 *  - stdio: newline-delimited JSON-RPC over the child's stdin/stdout
 *  - streamable HTTP: JSON-RPC POSTs answered with JSON or an SSE stream
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';

export const MCP_PROTOCOL_VERSION = '2025-06-18';
const CLIENT_INFO = { name: 'WealthAgent', version: '3.0.0' };

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export interface McpContent {
  type: string;
  text?: string;
  [key: string]: unknown;
}

export interface McpToolResult {
  content?: McpContent[];
  structuredContent?: unknown;
  isError?: boolean;
}

interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class McpError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: unknown
  ) {
    super(message);
    this.name = 'McpError';
  }
}

export interface McpTransport extends EventEmitter {
  /** Send a request and resolve with the JSON-RPC result. */
  request(method: string, params: unknown, timeoutMs: number): Promise<unknown>;
  notify(method: string, params?: unknown): Promise<void>;
  close(): Promise<void>;
  readonly alive: boolean;
}

// ---------------------------------------------------------------------------
// stdio
// ---------------------------------------------------------------------------

export interface StdioOptions {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  /** Lines of stderr kept for error reports. */
  stderrLines?: number;
}

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class StdioTransport extends EventEmitter implements McpTransport {
  private child: ChildProcess | null = null;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private stderrTail: string[] = [];
  private exitInfo: string | null = null;
  private spawnError: Error | null = null;

  constructor(private readonly opts: StdioOptions) {
    super();
  }

  get alive(): boolean {
    return !!this.child && this.exitInfo === null && !this.spawnError;
  }

  get stderr(): string[] {
    return [...this.stderrTail];
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const child = spawn(this.opts.command, this.opts.args, {
        cwd: this.opts.cwd,
        env: this.opts.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.child = child;
      child.on('error', (err) => {
        this.spawnError = err;
        const message = describeSpawnError(this.opts.command, err);
        this.failAll(new McpError(message));
        this.emit('exit', message);
        if (!settled) {
          settled = true;
          reject(new McpError(message));
        }
      });
      child.on('spawn', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      child.on('exit', (code, signal) => {
        this.exitInfo = signal ? `signal ${signal}` : `exit code ${code}`;
        const tail = this.stderrTail.slice(-8).join('\n');
        const message =
          `The MT5 MCP server stopped (${this.exitInfo}).` + (tail ? `\n${tail}` : '');
        this.failAll(new McpError(message));
        this.emit('exit', message);
      });
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => this.onStdout(chunk));
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        const lines = chunk.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (!lines.length) return;
        this.stderrTail.push(...lines);
        const max = this.opts.stderrLines ?? 200;
        if (this.stderrTail.length > max) this.stderrTail.splice(0, this.stderrTail.length - max);
        this.emit('stderr', lines);
      });
      child.stdin?.on('error', () => {
        /* reported through exit */
      });
    });
  }

  private onStdout(chunk: string) {
    this.buffer += chunk;
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg: JsonRpcMessage;
      try {
        msg = JSON.parse(line) as JsonRpcMessage;
      } catch {
        // Servers sometimes print banners on stdout; keep them for diagnostics.
        this.stderrTail.push(`[stdout] ${line}`);
        this.emit('stderr', [`[stdout] ${line}`]);
        continue;
      }
      this.handleMessage(msg);
    }
  }

  private handleMessage(msg: JsonRpcMessage) {
    if (msg.method && msg.id !== undefined && msg.id !== null) {
      // Server → client request (ping, roots/list, sampling …).
      const reply: JsonRpcMessage =
        msg.method === 'ping'
          ? { jsonrpc: '2.0', id: msg.id, result: {} }
          : msg.method === 'roots/list'
            ? { jsonrpc: '2.0', id: msg.id, result: { roots: [] } }
            : {
                jsonrpc: '2.0',
                id: msg.id,
                error: { code: -32601, message: `Method not supported: ${msg.method}` },
              };
      this.write(reply);
      return;
    }
    if (msg.method) {
      this.emit('notification', msg);
      return;
    }
    const id = typeof msg.id === 'number' ? msg.id : Number(msg.id);
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (msg.error) {
      pending.reject(new McpError(msg.error.message, msg.error.code, msg.error.data));
    } else {
      pending.resolve(msg.result);
    }
  }

  private write(msg: JsonRpcMessage) {
    if (!this.child?.stdin || !this.alive) throw new McpError(this.deadMessage());
    this.child.stdin.write(`${JSON.stringify(msg)}\n`);
  }

  private deadMessage(): string {
    if (this.spawnError) return describeSpawnError(this.opts.command, this.spawnError);
    const tail = this.stderrTail.slice(-8).join('\n');
    return (
      `The MT5 MCP server is not running${this.exitInfo ? ` (${this.exitInfo})` : ''}.` +
      (tail ? `\n${tail}` : '')
    );
  }

  request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const tail = this.stderrTail.slice(-5).join('\n');
        reject(
          new McpError(
            `MT5 MCP request "${method}" timed out after ${Math.round(timeoutMs / 1000)} s.` +
              (tail ? `\n${tail}` : '')
          )
        );
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ jsonrpc: '2.0', id, method, params });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e as Error);
      }
    });
  }

  async notify(method: string, params?: unknown): Promise<void> {
    this.write({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) });
  }

  private failAll(err: Error) {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
      this.pending.delete(id);
    }
  }

  async close(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.failAll(new McpError('MT5 link closed'));
    if (!child || child.exitCode !== null) return;
    try {
      child.stdin?.end();
    } catch {
      /* ignore */
    }
    if (process.platform === 'win32' && child.pid) {
      // uv starts python as a grandchild; kill the whole tree.
      try {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      } catch {
        child.kill();
      }
    } else {
      child.kill('SIGTERM');
      setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
      }, 3000).unref?.();
    }
  }
}

export function describeSpawnError(command: string, err: Error): string {
  const code = (err as Error & { code?: string }).code;
  if (code === 'ENOENT') {
    return (
      `Could not start "${command}": the program was not found. ` +
      (/(^|[\\/])uv(\.exe)?$/i.test(command)
        ? 'Install uv (https://docs.astral.sh/uv/) or set the full path to uv.exe in the MT5 connection settings.'
        : 'Check the command or set its full path.')
    );
  }
  if (code === 'EACCES') return `Could not start "${command}": permission denied.`;
  return `Could not start "${command}": ${err.message}`;
}

// ---------------------------------------------------------------------------
// streamable HTTP
// ---------------------------------------------------------------------------

export class HttpTransport extends EventEmitter implements McpTransport {
  private sessionId: string | null = null;
  private nextId = 1;
  private closed = false;

  constructor(private readonly url: string) {
    super();
  }

  get alive(): boolean {
    return !this.closed;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
    };
    if (this.sessionId) h['Mcp-Session-Id'] = this.sessionId;
    return h;
  }

  async request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const id = this.nextId++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let res: Response;
      try {
        res = await fetch(this.url, {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
          signal: controller.signal,
        });
      } catch (e) {
        if (controller.signal.aborted)
          throw new McpError(
            `MT5 MCP request "${method}" timed out after ${Math.round(timeoutMs / 1000)} s.`
          );
        throw new McpError(`Cannot reach the MT5 MCP server at ${this.url}: ${errText(e)}`);
      }
      const sid = res.headers.get('mcp-session-id');
      if (sid) this.sessionId = sid;
      if (!res.ok) {
        const body = (await res.text().catch(() => '')).slice(0, 400);
        throw new McpError(`MT5 MCP server answered HTTP ${res.status}. ${body}`.trim());
      }
      const type = res.headers.get('content-type') ?? '';
      const text = await res.text();
      const messages = type.includes('text/event-stream') ? parseSse(text) : [JSON.parse(text)];
      for (const m of messages as JsonRpcMessage[]) {
        if (m.id !== id) continue;
        if (m.error) throw new McpError(m.error.message, m.error.code, m.error.data);
        return m.result;
      }
      throw new McpError(`MT5 MCP server sent no answer for "${method}".`);
    } finally {
      clearTimeout(timer);
    }
  }

  async notify(method: string, params?: unknown): Promise<void> {
    try {
      await fetch(this.url, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          jsonrpc: '2.0',
          method,
          ...(params !== undefined ? { params } : {}),
        }),
      });
    } catch {
      /* notifications are best effort */
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (!this.sessionId) return;
    try {
      await fetch(this.url, { method: 'DELETE', headers: this.headers() });
    } catch {
      /* ignore */
    }
  }
}

export function parseSse(text: string): unknown[] {
  const out: unknown[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (!data) continue;
    try {
      out.push(JSON.parse(data));
    } catch {
      /* ignore keep-alives */
    }
  }
  return out;
}

function errText(e: unknown): string {
  if (e instanceof Error) {
    const cause = (e as Error & { cause?: unknown }).cause;
    return cause instanceof Error ? `${e.message} (${cause.message})` : e.message;
  }
  return String(e);
}

// ---------------------------------------------------------------------------
// client
// ---------------------------------------------------------------------------

export class McpClient {
  serverInfo: { name?: string; version?: string } = {};
  instructions = '';

  constructor(
    readonly transport: McpTransport,
    private readonly timeoutMs: number
  ) {}

  async initialize(): Promise<void> {
    const result = (await this.transport.request(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      },
      this.timeoutMs
    )) as { serverInfo?: { name?: string; version?: string }; instructions?: string };
    this.serverInfo = result?.serverInfo ?? {};
    this.instructions = result?.instructions ?? '';
    await this.transport.notify('notifications/initialized');
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = (await this.transport.request(
        'tools/list',
        cursor ? { cursor } : {},
        this.timeoutMs
      )) as { tools?: McpTool[]; nextCursor?: string };
      tools.push(...(res?.tools ?? []));
      if (!res?.nextCursor) break;
      cursor = res.nextCursor;
    }
    return tools;
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs = this.timeoutMs
  ): Promise<McpToolResult> {
    return (await this.transport.request(
      'tools/call',
      { name, arguments: args },
      timeoutMs
    )) as McpToolResult;
  }

  close(): Promise<void> {
    return this.transport.close();
  }
}
