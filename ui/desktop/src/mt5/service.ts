/**
 * Main-process MetaTrader 5 link: owns the MCP server process, keeps its settings,
 * and serves tool calls for the dashboard over IPC.
 */
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpTransport, McpClient, StdioTransport, type McpTool } from './mcpClient';
import { buildLaunch, resolveUv, settingsProblem } from './launch';
import { parseToolResult } from './result';
import {
  DEFAULT_MT5_LINK_SETTINGS,
  type Mt5CallResponse,
  type Mt5DiagnosticReport,
  type Mt5DiagnosticStep,
  type Mt5LinkSettings,
  type Mt5LinkState,
  type Mt5LinkStatus,
  type Mt5ToolInfo,
} from './types';

export interface SecretBox {
  isEncryptionAvailable: () => boolean;
  encryptString: (plain: string) => Buffer;
  decryptString: (data: Buffer) => string;
}

export interface Mt5ServiceOptions {
  userDataDir: string;
  secretBox: SecretBox;
  log: (msg: string) => void;
  /** Extra PATH entries (e.g. the login-shell PATH on macOS/Linux). */
  resolvePath?: () => Promise<string | null>;
  /** Folder with the uv binary bundled in the app (fallback). */
  bundledBinDir?: string;
}

/** Tools the dashboard needs; used by diagnostics to flag an incompatible server. */
export const CORE_MT5_TOOLS = ['mt5_status', 'mt5_quote', 'mt5_bars', 'mt5_positions'];
const LEGACY_CORE_TOOLS = ['get_account_info', 'get_symbol_price'];

export function toToolInfo(t: McpTool): Mt5ToolInfo {
  const schema = (t.inputSchema ?? {}) as Record<string, unknown>;
  const props = (schema.properties ?? {}) as Record<string, unknown>;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  return {
    name: t.name,
    description: t.description ?? '',
    inputSchema: schema,
    params: Object.keys(props),
    required,
  };
}

export class Mt5LinkService extends EventEmitter {
  private settings: Mt5LinkSettings;
  private password: string | null = null;
  private client: McpClient | null = null;
  private tools: Mt5ToolInfo[] = [];
  private logs: string[] = [];
  private connecting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private lastAutoReconnect = 0;
  private status: Mt5LinkStatus = {
    phase: 'idle',
    detail: 'Not connected',
    error: null,
    serverName: '',
    serverVersion: '',
    commandLine: '',
    toolCount: 0,
    connectedAt: null,
    hasPassword: false,
  };

  constructor(private readonly opts: Mt5ServiceOptions) {
    super();
    this.settings = this.loadSettings();
    this.password = this.loadPassword();
    this.status.hasPassword = !!this.password;
  }

  // ---- persistence --------------------------------------------------------

  private get settingsFile() {
    return path.join(this.opts.userDataDir, 'mt5-link.json');
  }

  private get secretFile() {
    return path.join(this.opts.userDataDir, 'mt5-link.secret');
  }

  private loadSettings(): Mt5LinkSettings {
    try {
      const raw = JSON.parse(
        fs.readFileSync(this.settingsFile, 'utf8')
      ) as Partial<Mt5LinkSettings>;
      return { ...DEFAULT_MT5_LINK_SETTINGS, ...raw };
    } catch {
      return { ...DEFAULT_MT5_LINK_SETTINGS };
    }
  }

  private loadPassword(): string | null {
    try {
      if (!fs.existsSync(this.secretFile) || !this.opts.secretBox.isEncryptionAvailable())
        return null;
      const buf = Buffer.from(fs.readFileSync(this.secretFile, 'utf8'), 'base64');
      return this.opts.secretBox.decryptString(buf) || null;
    } catch (e) {
      this.log(`Could not read the saved MT5 password: ${String(e)}`);
      return null;
    }
  }

  private savePassword(password: string | null) {
    this.password = password || null;
    try {
      if (!password) {
        if (fs.existsSync(this.secretFile)) fs.unlinkSync(this.secretFile);
      } else if (this.opts.secretBox.isEncryptionAvailable()) {
        fs.mkdirSync(this.opts.userDataDir, { recursive: true });
        const enc = this.opts.secretBox.encryptString(password);
        fs.writeFileSync(this.secretFile, enc.toString('base64'), { mode: 0o600 });
      }
    } catch (e) {
      this.log(`Could not save the MT5 password: ${String(e)}`);
    }
    this.setStatus({ hasPassword: !!this.password });
  }

  // ---- state --------------------------------------------------------------

  private log(line: string) {
    const stamped = `${new Date().toISOString().slice(11, 19)} ${line}`;
    this.logs.push(stamped);
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    this.opts.log(`[mt5] ${line}`);
  }

  private setStatus(patch: Partial<Mt5LinkStatus>) {
    this.status = { ...this.status, ...patch };
    this.emit('status', this.getStatus());
  }

  getStatus(): Mt5LinkStatus {
    return { ...this.status };
  }

  getSettings(): Mt5LinkSettings {
    return { ...this.settings };
  }

  getLogs(): string[] {
    return [...this.logs];
  }

  getState(): Mt5LinkState {
    return {
      settings: this.getSettings(),
      status: this.getStatus(),
      tools: [...this.tools],
      canEncrypt: this.opts.secretBox.isEncryptionAvailable(),
      uvCommand: this.uvCommand(),
    };
  }

  async saveSettings(patch: Partial<Mt5LinkSettings>, password?: string | null): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    fs.mkdirSync(this.opts.userDataDir, { recursive: true });
    fs.writeFileSync(this.settingsFile, JSON.stringify(this.settings, null, 2));
    if (password !== undefined) this.savePassword(password);
  }

  isConfigured(): boolean {
    return settingsProblem(this.settings) === '';
  }

  // ---- connection ---------------------------------------------------------

  private async baseEnv(): Promise<Record<string, string | undefined>> {
    const env: Record<string, string | undefined> = { ...process.env };
    const extra = this.opts.resolvePath ? await this.opts.resolvePath().catch(() => null) : null;
    if (extra) env.PATH = extra;
    return env;
  }

  private uvCommand(): string {
    return resolveUv(this.settings.uvPath, {
      platform: process.platform,
      env: process.env,
      homedir: os.homedir(),
      bundledBinDir: this.opts.bundledBinDir,
      exists: (p) => {
        try {
          return fs.statSync(p).isFile();
        } catch {
          return false;
        }
      },
    });
  }

  connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    this.connecting = this.doConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async doConnect(): Promise<void> {
    await this.closeClient();
    const problem = settingsProblem(this.settings);
    if (problem) {
      this.setStatus({ phase: 'error', detail: 'Not configured', error: problem });
      throw new Error(problem);
    }
    const s = this.settings;
    const timeoutMs = Math.max(10, s.timeoutSec || 120) * 1000;
    try {
      let client: McpClient;
      if (s.mode === 'remote') {
        this.setStatus({
          phase: 'starting',
          detail: `Connecting to ${s.remoteUrl}`,
          error: null,
          commandLine: s.remoteUrl,
        });
        client = new McpClient(new HttpTransport(s.remoteUrl.trim()), timeoutMs);
      } else {
        const spec = buildLaunch(s, this.password, await this.baseEnv(), this.uvCommand());
        if (s.mode === 'local' && !fs.existsSync(s.projectDir.trim())) {
          throw new Error(`The project folder does not exist: ${s.projectDir}`);
        }
        this.setStatus({
          phase: 'starting',
          detail: 'Starting the MT5 MCP server…',
          error: null,
          commandLine: spec.commandLine,
        });
        this.log(`starting: ${spec.commandLine}`);
        const transport = new StdioTransport({
          command: spec.command,
          args: spec.args,
          env: spec.env,
          cwd: s.mode === 'local' ? s.projectDir.trim() : undefined,
        });
        transport.on('stderr', (lines: string[]) => lines.forEach((l) => this.log(l)));
        transport.on('exit', (message: string) => {
          if (this.client?.transport !== transport) return;
          this.log(message.split('\n')[0]);
          this.client = null;
          this.setStatus({
            phase: 'error',
            detail: 'Server stopped',
            error: message,
            connectedAt: null,
          });
        });
        await transport.start();
        client = new McpClient(transport, timeoutMs);
      }
      this.client = client;
      this.setStatus({ phase: 'initializing', detail: 'Handshaking with the MCP server…' });
      await client.initialize();
      const tools = (await client.listTools()).map(toToolInfo);
      this.tools = tools;
      this.log(
        `connected to ${client.serverInfo.name ?? 'MCP server'} ${client.serverInfo.version ?? ''} — ${tools.length} tools`
      );
      this.setStatus({
        phase: 'ready',
        detail: `Connected — ${tools.length} tools`,
        error: null,
        serverName: client.serverInfo.name ?? '',
        serverVersion: client.serverInfo.version ?? '',
        toolCount: tools.length,
        connectedAt: Date.now(),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.log(`connect failed: ${message.split('\n')[0]}`);
      await this.closeClient();
      this.setStatus({
        phase: 'error',
        detail: 'Connection failed',
        error: message,
        connectedAt: null,
      });
      throw new Error(message, { cause: e });
    }
  }

  private async closeClient() {
    const c = this.client;
    this.client = null;
    this.tools = [];
    if (c) await c.close().catch(() => undefined);
  }

  async disconnect(): Promise<void> {
    await this.closeClient();
    this.setStatus({
      phase: 'stopped',
      detail: 'Disconnected',
      error: null,
      connectedAt: null,
      toolCount: 0,
    });
  }

  // ---- calls --------------------------------------------------------------

  call(
    tool: string,
    args: Record<string, unknown> = {},
    timeoutMs?: number
  ): Promise<Mt5CallResponse> {
    const run = async (): Promise<Mt5CallResponse> => {
      const started = Date.now();
      try {
        if (!this.client || !this.client.transport.alive) {
          // Reconnect lazily, but not in a tight loop when the server keeps failing.
          if (this.status.phase === 'error' && Date.now() - this.lastAutoReconnect < 10_000) {
            throw new Error(this.status.error ?? 'MT5 link is not connected');
          }
          this.lastAutoReconnect = Date.now();
          await this.connect();
        }
        const client = this.client;
        if (!client) throw new Error(this.status.error ?? 'MT5 link is not connected');
        const raw = await client.callTool(tool, args, timeoutMs);
        const parsed = parseToolResult(raw);
        return { ...parsed, durationMs: Date.now() - started };
      } catch (e) {
        return {
          ok: false,
          data: null,
          text: '',
          error: e instanceof Error ? e.message : String(e),
          durationMs: Date.now() - started,
        };
      }
    };
    // MetaTrader5's Python API is not thread safe: run one call at a time.
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  // ---- diagnostics --------------------------------------------------------

  async diagnose(): Promise<Mt5DiagnosticReport> {
    const steps: Mt5DiagnosticStep[] = [];
    const add = (id: string, label: string, ok: boolean, detail: string) => {
      steps.push({ id, label, ok, detail });
      return ok;
    };
    const s = this.settings;
    const problem = settingsProblem(s);
    if (!add('settings', 'Settings', !problem, problem || `Mode: ${s.mode}`)) {
      return { ok: false, steps, stderr: [] };
    }
    if (s.mode === 'local') {
      const dir = s.projectDir.trim();
      const hasDir = fs.existsSync(dir);
      const hasPyproject = hasDir && fs.existsSync(path.join(dir, 'pyproject.toml'));
      const hasLock = hasDir && fs.existsSync(path.join(dir, 'uv.lock'));
      const lockProblem = s.locked && !hasLock;
      if (
        !add(
          'project',
          'Project folder',
          hasPyproject && !lockProblem,
          !hasDir
            ? `Folder not found: ${dir}`
            : !hasPyproject
              ? `No pyproject.toml in ${dir}`
              : lockProblem
                ? 'pyproject.toml found, but uv.lock is missing — `--locked` will fail. Run `uv lock` once or untick "--locked".'
                : 'pyproject.toml found'
        )
      ) {
        return { ok: false, steps, stderr: [] };
      }
      const uv = this.uvCommand();
      const version = await runOnce(uv, ['--version'], await this.baseEnv());
      if (!add('uv', 'uv', version.ok, version.ok ? `${version.output} (${uv})` : version.output)) {
        return { ok: false, steps, stderr: [] };
      }
    }
    try {
      await this.connect();
      add(
        'handshake',
        'MCP handshake',
        true,
        `${this.status.serverName || 'server'} ${this.status.serverVersion}`.trim()
      );
    } catch (e) {
      add('handshake', 'MCP handshake', false, e instanceof Error ? e.message : String(e));
      return { ok: false, steps, stderr: this.logs.slice(-40) };
    }
    const names = this.tools.map((t) => t.name);
    const missing = CORE_MT5_TOOLS.filter((t) => !names.includes(t));
    const legacy = LEGACY_CORE_TOOLS.every((t) => names.includes(t));
    add(
      'tools',
      'Tools',
      missing.length === 0 || legacy,
      missing.length === 0
        ? `${names.length} tools, including ${CORE_MT5_TOOLS.join(', ')}`
        : legacy
          ? `${names.length} tools (legacy metatrader-mcp-server naming)`
          : `Missing: ${missing.join(', ')}. Found: ${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''}`
    );
    const statusTool = names.includes('mt5_status')
      ? 'mt5_status'
      : legacy
        ? 'get_account_info'
        : null;
    if (statusTool) {
      const res = await this.call(statusTool, {});
      const d = (res.data ?? {}) as Record<string, unknown>;
      const account = (typeof d.account === 'object' && d.account ? d.account : d) as Record<
        string,
        unknown
      >;
      const connected = res.ok && d.connected !== false;
      add(
        'terminal',
        'MetaTrader 5 terminal',
        connected,
        connected
          ? `Login ${String(account.login ?? '?')} · ${String(account.server ?? '?')} · balance ${String(account.balance ?? '?')} ${String(account.currency ?? '')}`.trim()
          : res.error ||
              String(d.error ?? d.message ?? res.text ?? 'mt5_status reported connected = false')
      );
    }
    return { ok: steps.every((x) => x.ok), steps, stderr: this.logs.slice(-40) };
  }
}

function runOnce(
  command: string,
  args: string[],
  env: Record<string, string | undefined>
): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const finish = (r: { ok: boolean; output: string }) => {
      if (done) return;
      done = true;
      resolve(r);
    };
    try {
      const child = spawn(command, args, { env: env as Record<string, string>, windowsHide: true });
      const timer = setTimeout(() => {
        child.kill();
        finish({ ok: false, output: `"${command} ${args.join(' ')}" did not answer in 20 s` });
      }, 20_000);
      child.stdout?.on('data', (c: Buffer) => (out += c.toString()));
      child.stderr?.on('data', (c: Buffer) => (out += c.toString()));
      child.on('error', (err) => {
        clearTimeout(timer);
        const code = (err as Error & { code?: string }).code;
        finish({
          ok: false,
          output:
            code === 'ENOENT'
              ? `"${command}" was not found. Install uv (https://docs.astral.sh/uv/) or set the full path to uv.exe.`
              : err.message,
        });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        finish({ ok: code === 0, output: out.trim() || `exit code ${code}` });
      });
    } catch (e) {
      finish({ ok: false, output: e instanceof Error ? e.message : String(e) });
    }
  });
}
