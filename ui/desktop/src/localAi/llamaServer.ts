/**
 * Runs the bundled llama.cpp `llama-server` as a child process of the desktop app.
 * The server listens on 127.0.0.1 only and requires a random API key, and exposes the
 * OpenAI-compatible API that the agent backend uses through the "WealthAgent Local" provider.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, promises as fs, readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_LOCAL_AI_SETTINGS,
  type LocalAiRuntimeInfo,
  type LocalAiSettings,
  type LocalAiStatus,
} from './types';
import { modelAlias } from './scan';

export interface LlamaServerManagerOptions {
  resourcesPath: string;
  isPackaged: boolean;
  /** ui/desktop (dev) — used to find src/llama when not packaged */
  appRoot: string;
  userDataDir: string;
  log?: (msg: string) => void;
  /** test hook */
  fetchImpl?: typeof fetch;
}

type Variant = 'gpu' | 'cpu' | 'custom';
const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const LOG_LINES = 400;

export function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function buildServerArgs(opts: {
  modelPath: string;
  port: number;
  settings: LocalAiSettings;
  variant: Variant;
  projectorPath?: string;
}): string[] {
  const { settings: s, variant } = opts;
  const args = [
    '-m',
    opts.modelPath,
    '--host',
    '127.0.0.1',
    '--port',
    String(opts.port),
    '-c',
    String(Math.max(512, Math.round(s.contextSize))),
    '--alias',
    modelAlias(path.basename(opts.modelPath)),
    '--jinja',
    '-ngl',
    variant === 'cpu' ? '0' : s.gpuLayers < 0 ? '999' : String(Math.round(s.gpuLayers)),
  ];
  if (s.apiKey) args.push('--api-key', s.apiKey);
  if (s.threads > 0) args.push('-t', String(Math.round(s.threads)));
  if (s.vision && opts.projectorPath) args.push('--mmproj', opts.projectorPath);
  if (s.extraArgs.trim()) args.push(...splitArgs(s.extraArgs));
  return args;
}

export async function findFreePort(preferred: number): Promise<number> {
  const tryPort = (port: number) =>
    new Promise<number | null>((resolve) => {
      const srv = net.createServer();
      srv.unref();
      srv.once('error', () => resolve(null));
      srv.listen({ port, host: '127.0.0.1' }, () => {
        const addr = srv.address();
        const got = typeof addr === 'object' && addr ? addr.port : port;
        srv.close(() => resolve(got));
      });
    });
  for (let p = preferred; p < preferred + 20; p++) {
    const ok = await tryPort(p);
    if (ok) return ok;
  }
  const any = await tryPort(0);
  if (!any) throw new Error('No free local port for the AI server');
  return any;
}

export class LlamaServerManager extends EventEmitter {
  private proc: ChildProcess | null = null;
  private status: LocalAiStatus = { phase: 'stopped' };
  private logs: string[] = [];
  private settings: LocalAiSettings;
  private readonly settingsFile: string;
  private startToken = 0;
  private readonly log: (msg: string) => void;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: LlamaServerManagerOptions) {
    super();
    this.settingsFile = path.join(opts.userDataDir, 'local-ai.json');
    this.log = opts.log ?? (() => undefined);
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.settings = this.loadSettings();
  }

  // ------------------------------------------------------------------ settings
  private loadSettings(): LocalAiSettings {
    let saved: Partial<LocalAiSettings> = {};
    try {
      saved = JSON.parse(readFileSync(this.settingsFile, 'utf8'));
    } catch {
      /* first run */
    }
    const s = { ...DEFAULT_LOCAL_AI_SETTINGS, ...saved };
    if (!s.apiKey) s.apiKey = crypto.randomBytes(24).toString('hex');
    return s;
  }

  getSettings(): LocalAiSettings {
    return { ...this.settings };
  }

  async saveSettings(patch: Partial<LocalAiSettings>): Promise<LocalAiSettings> {
    const { apiKey: _ignored, ...rest } = patch; // the key is never set from the renderer
    this.settings = { ...this.settings, ...rest };
    await fs.mkdir(path.dirname(this.settingsFile), { recursive: true });
    await fs.writeFile(this.settingsFile, JSON.stringify(this.settings, null, 2), 'utf8');
    return this.getSettings();
  }

  // ------------------------------------------------------------------ binaries
  private variantDir(variant: 'gpu' | 'cpu'): string[] {
    const roots = this.opts.isPackaged
      ? [path.join(this.opts.resourcesPath, 'llama')]
      : [path.join(this.opts.appRoot, 'src', 'llama'), path.join(this.opts.resourcesPath, 'llama')];
    return roots.map((r) => path.join(r, variant));
  }

  bundledBinary(variant: 'gpu' | 'cpu'): string | null {
    for (const d of this.variantDir(variant)) {
      const p = path.join(d, EXE);
      if (existsSync(p)) return p;
    }
    return null;
  }

  private bundledVersion(): string | null {
    for (const variant of ['gpu', 'cpu'] as const) {
      for (const d of this.variantDir(variant)) {
        try {
          return readFileSync(path.join(path.dirname(d), 'VERSION'), 'utf8').trim();
        } catch {
          /* next */
        }
      }
    }
    return null;
  }

  runtimeInfo(): LocalAiRuntimeInfo {
    return {
      platform: process.platform,
      arch: process.arch,
      totalMemBytes: os.totalmem(),
      freeMemBytes: os.freemem(),
      cpuCount: os.cpus().length,
      bundled: { gpu: this.bundledBinary('gpu'), cpu: this.bundledBinary('cpu') },
      version: this.bundledVersion(),
    };
  }

  private candidates(): Array<{ variant: Variant; bin: string }> {
    const s = this.settings;
    const env = process.env.WEALTHAGENT_LLAMA_SERVER;
    if (s.customServerPath.trim() || env) {
      const bin = (s.customServerPath.trim() || env) as string;
      return [{ variant: 'custom', bin }];
    }
    const gpu = this.bundledBinary('gpu');
    const cpu = this.bundledBinary('cpu');
    const order: Array<'gpu' | 'cpu'> =
      s.backend === 'gpu' ? ['gpu'] : s.backend === 'cpu' ? ['cpu'] : ['gpu', 'cpu'];
    return order
      .map((v) => ({ variant: v as Variant, bin: v === 'gpu' ? gpu : cpu }))
      .filter((c): c is { variant: Variant; bin: string } => Boolean(c.bin));
  }

  // ------------------------------------------------------------------ status/logs
  getStatus(): LocalAiStatus {
    return { ...this.status };
  }

  getLogs(): string[] {
    return [...this.logs];
  }

  private setStatus(next: LocalAiStatus) {
    this.status = next;
    this.emit('status', this.getStatus());
  }

  private pushLog(chunk: string) {
    const lines = chunk.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return;
    this.logs.push(...lines);
    if (this.logs.length > LOG_LINES) this.logs.splice(0, this.logs.length - LOG_LINES);
    this.emit('log', lines);
  }

  // ------------------------------------------------------------------ lifecycle
  async start(modelPath: string, projectorPath?: string): Promise<LocalAiStatus> {
    if (!existsSync(modelPath)) throw new Error(`Model file not found: ${modelPath}`);
    await this.stop();
    const token = ++this.startToken;
    const candidates = this.candidates();
    if (!candidates.length) {
      const msg =
        'llama-server is not bundled in this build. Set a custom llama-server path in Advanced settings.';
      this.setStatus({ phase: 'error', modelPath, error: msg });
      throw new Error(msg);
    }
    await this.saveSettings({ lastModelPath: modelPath });
    this.logs = [];
    let lastError = '';
    for (let i = 0; i < candidates.length; i++) {
      const { variant, bin } = candidates[i];
      if (token !== this.startToken) return this.getStatus();
      try {
        await this.launch(token, bin, variant, modelPath, projectorPath);
        return this.getStatus();
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        this.pushLog(`[wealthagent] ${variant} backend failed: ${lastError}`);
        await this.killProc();
        if (token !== this.startToken) return this.getStatus();
        if (i < candidates.length - 1) this.pushLog('[wealthagent] retrying on CPU…');
      }
    }
    this.setStatus({
      phase: 'error',
      modelPath,
      modelAlias: modelAlias(path.basename(modelPath)),
      error: lastError,
    });
    throw new Error(lastError);
  }

  private async launch(
    token: number,
    bin: string,
    variant: Variant,
    modelPath: string,
    projectorPath?: string
  ): Promise<void> {
    const port = await findFreePort(this.settings.preferredPort);
    const args = buildServerArgs({
      modelPath,
      port,
      settings: this.settings,
      variant,
      projectorPath,
    });
    const binDir = path.dirname(bin);
    const env = { ...process.env };
    if (process.platform === 'linux') {
      env.LD_LIBRARY_PATH = [binDir, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
    }
    const alias = modelAlias(path.basename(modelPath));
    const baseUrl = `http://127.0.0.1:${port}`;
    this.log(`[local-ai] starting ${bin} (${variant}) on ${baseUrl}`);
    this.pushLog(
      `[wealthagent] ${path.basename(bin)} (${variant}) ${args.filter((a) => a !== this.settings.apiKey).join(' ')}`
    );
    const proc = spawn(bin, args, {
      cwd: binDir,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc = proc;
    proc.stdout?.on('data', (d: Buffer) => this.pushLog(d.toString()));
    proc.stderr?.on('data', (d: Buffer) => this.pushLog(d.toString()));
    this.setStatus({
      phase: 'starting',
      modelPath,
      modelAlias: alias,
      port,
      baseUrl,
      backendUsed: variant,
      pid: proc.pid,
      startedAt: Date.now(),
    });

    let exited: { code: number | null; signal: string | null } | null = null;
    let spawnError: Error | null = null;
    proc.once('error', (e) => (spawnError = e));
    proc.once('exit', (code, signal) => {
      exited = { code, signal };
      if (this.proc === proc) {
        this.proc = null;
        if (this.status.phase === 'ready') {
          this.setStatus({
            phase: 'error',
            modelPath,
            modelAlias: alias,
            error: `llama-server exited (code ${code ?? signal})`,
          });
        }
      }
    });

    let sizeBytes = 0;
    try {
      sizeBytes = (await fs.stat(modelPath)).size;
    } catch {
      /* ignore */
    }
    // generous: ~40 MB/s disk + warmup, between 2 and 20 minutes
    const timeoutMs = Math.min(
      20 * 60_000,
      Math.max(120_000, (sizeBytes / (40 * 1024 * 1024)) * 1000 + 60_000)
    );
    const deadline = Date.now() + timeoutMs;
    let announcedLoading = false;
    while (Date.now() < deadline) {
      if (token !== this.startToken) throw new Error('cancelled');
      if (spawnError) throw spawnError;
      if (exited) {
        const e = exited as { code: number | null; signal: string | null };
        throw new Error(
          `llama-server exited before the model was ready (code ${e.code ?? e.signal})`
        );
      }
      try {
        const res = await this.fetchImpl(`${baseUrl}/health`, {
          headers: { Authorization: `Bearer ${this.settings.apiKey}` },
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) {
          this.setStatus({ ...this.status, phase: 'ready', readyAt: Date.now(), error: undefined });
          this.log(`[local-ai] ready: ${alias}`);
          return;
        }
        if (res.status === 503 && !announcedLoading) {
          announcedLoading = true;
          this.setStatus({ ...this.status, phase: 'loading' });
        }
      } catch {
        /* not listening yet */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`Model did not become ready within ${Math.round(timeoutMs / 60000)} min`);
  }

  private async killProc(): Promise<void> {
    const proc = this.proc;
    if (!proc || proc.exitCode !== null) {
      this.proc = null;
      return;
    }
    this.proc = null;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          /* gone */
        }
        resolve();
      }, 5000);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        if (process.platform === 'win32' && proc.pid) {
          spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { windowsHide: true });
        } else {
          proc.kill('SIGTERM');
        }
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  async stop(): Promise<LocalAiStatus> {
    this.startToken++;
    if (!this.proc) {
      if (this.status.phase !== 'stopped' && this.status.phase !== 'error')
        this.setStatus({ phase: 'stopped' });
      return this.getStatus();
    }
    this.setStatus({ ...this.status, phase: 'stopping' });
    await this.killProc();
    this.setStatus({ phase: 'stopped' });
    return this.getStatus();
  }

  /** Synchronous best-effort kill for app shutdown. */
  killNow(): void {
    const proc = this.proc;
    this.proc = null;
    if (!proc || proc.exitCode !== null) return;
    try {
      if (process.platform === 'win32' && proc.pid) {
        spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { windowsHide: true });
      } else {
        proc.kill('SIGTERM');
      }
    } catch {
      /* already gone */
    }
  }
}
