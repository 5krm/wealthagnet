/**
 * Pure helpers that turn MT5 link settings into a process launch / extension config.
 * No Node imports: the renderer uses these too.
 */
import type { Mt5LinkSettings } from './types';

export interface LaunchSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** Display string, never contains the password. */
  commandLine: string;
}

export function splitCommand(command: string): { cmd: string; args: string[] } {
  const parts = command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const clean = parts.map((p) => p.replace(/^["'](.*)["']$/, '$1'));
  return { cmd: clean[0] ?? '', args: clean.slice(1) };
}

export function quoteArg(a: string): string {
  return /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a;
}

/** Arguments for `uv` that start the metatrader5-local-mcp server. */
export function uvArgs(s: Pick<Mt5LinkSettings, 'projectDir' | 'locked' | 'script'>): string[] {
  const args: string[] = [];
  if (s.projectDir.trim()) args.push('--directory', s.projectDir.trim());
  args.push('run');
  if (s.locked) args.push('--locked');
  args.push(s.script.trim() || 'mt5-mcp');
  return args;
}

/** Server environment variables (without the password) derived from the settings. */
export function serverEnv(s: Mt5LinkSettings): Record<string, string> {
  const env: Record<string, string> = {};
  if (s.tradeMode) env.MT5_TRADE_MODE = s.tradeMode;
  if (s.login.trim()) env.MT5_LOGIN = s.login.trim();
  if (s.server.trim()) env.MT5_SERVER = s.server.trim();
  if (s.useActiveAccount) env.MT5_USE_ACTIVE_ACCOUNT = 'true';
  if (s.terminalPath.trim()) env.MT5_TERMINAL_PATH = s.terminalPath.trim();
  if (s.terminalTimeoutMs.trim()) env.MT5_TIMEOUT_MS = s.terminalTimeoutMs.trim();
  if (s.marketTimeOffsetMinutes.trim())
    env.MT5_MARKET_TIME_OFFSET_MINUTES = s.marketTimeOffsetMinutes.trim();
  if (s.envFile.trim()) env.MT5_ENV_FILE = s.envFile.trim();
  return env;
}

export interface UvLookup {
  platform: string;
  env: Record<string, string | undefined>;
  homedir: string;
  exists: (p: string) => boolean;
  /** uv shipped with WealthAgent (resources/bin on Windows); used when none is installed. */
  bundledBinDir?: string;
}

/** Desktop apps on Windows often miss the user's PATH additions; look where uv installs. */
export function resolveUv(explicit: string, lookup: UvLookup): string {
  if (explicit.trim()) return explicit.trim();
  const { platform, env, homedir, exists, bundledBinDir } = lookup;
  const candidates: string[] = [];
  if (platform === 'win32') {
    const join = (...parts: string[]) => parts.map((x) => x.replace(/[\\/]+$/, '')).join('\\');
    const home = env.USERPROFILE || homedir;
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    candidates.push(
      join(home, '.local', 'bin', 'uv.exe'),
      join(home, '.cargo', 'bin', 'uv.exe'),
      join(local, 'Programs', 'uv', 'uv.exe'),
      join(local, 'Microsoft', 'WinGet', 'Links', 'uv.exe'),
      join(home, 'scoop', 'shims', 'uv.exe'),
      join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin', 'uv.exe')
    );
  } else {
    const home = homedir.replace(/\/+$/, '');
    candidates.push(
      `${home}/.local/bin/uv`,
      `${home}/.cargo/bin/uv`,
      '/opt/homebrew/bin/uv',
      '/usr/local/bin/uv',
      '/usr/bin/uv'
    );
  }
  if (bundledBinDir) {
    const dir = bundledBinDir.replace(/[\\/]+$/, '');
    candidates.push(platform === 'win32' ? `${dir}\\uv.exe` : `${dir}/uv`);
  }
  return candidates.find((c) => exists(c)) ?? 'uv';
}

export function buildLaunch(
  s: Mt5LinkSettings,
  password: string | null,
  baseEnv: Record<string, string | undefined>,
  uvCommand: string
): LaunchSpec {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(baseEnv)) if (typeof v === 'string') env[k] = v;
  env.PYTHONUNBUFFERED = '1';
  env.PYTHONIOENCODING = 'utf-8';
  Object.assign(env, serverEnv(s));
  if (password && !s.useActiveAccount) env.MT5_PASSWORD = password;

  if (s.mode === 'custom') {
    const { cmd, args } = splitCommand(s.customCommand);
    return { command: cmd, args, env, commandLine: [cmd, ...args].map(quoteArg).join(' ') };
  }
  const args = uvArgs(s);
  return {
    command: uvCommand,
    args,
    env,
    commandLine: [uvCommand, ...args].map(quoteArg).join(' '),
  };
}

/** What is missing before the link can start. Empty string = ready. */
export function settingsProblem(s: Mt5LinkSettings): string {
  if (s.mode === 'local' && !s.projectDir.trim())
    return 'Choose the folder of your metatrader5-local-mcp project (the folder that contains pyproject.toml).';
  if (s.mode === 'remote' && !/^https?:\/\//i.test(s.remoteUrl.trim()))
    return 'Enter the http(s) URL of the MT5 MCP server.';
  if (s.mode === 'custom' && !s.customCommand.trim())
    return 'Enter the command that starts the MT5 MCP server.';
  return '';
}
