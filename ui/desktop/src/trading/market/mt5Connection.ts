import type { ExtensionConfig } from '../../types/extensions';
import { MT5_DEFAULT_EXTENSION_NAME } from './mt5Bridge';

/**
 * Builds the goose extension config for the MetaTrader 5 MCP server
 * (https://github.com/ariadng/metatrader-mcp-server, PyPI `metatrader-mcp-server`).
 *
 * The package's console script requires `--password` on the command line, which would
 * leave the password in plain text in config.yaml. Instead we launch the server module
 * through `uv` and hand credentials over as goose secrets (env_keys), which are stored
 * in the OS keychain and injected as environment variables at spawn time.
 */
export const MT5_SECRET_KEYS = {
  login: 'MT5_LOGIN',
  password: 'MT5_PASSWORD',
  server: 'MT5_SERVER',
} as const;

const LAUNCHER =
  'import os,runpy;e=os.environ;' +
  "e['login']=e.get('MT5_LOGIN','');e['password']=e.get('MT5_PASSWORD','');e['server']=e.get('MT5_SERVER','');" +
  "runpy.run_module('metatrader_mcp.server',run_name='__main__',alter_sys=True)";

export type Mt5ConnectionMode = 'local' | 'remote' | 'custom';

export interface Mt5ConnectionForm {
  mode: Mt5ConnectionMode;
  extensionName: string;
  /** Optional path to terminal64.exe when several terminals are installed. */
  terminalPath: string;
  /** Pinned package version, e.g. "0.5.1". Empty = latest. */
  packageVersion: string;
  /** streamable-http endpoint of an MT5 MCP server running on another (Windows) machine. */
  remoteUrl: string;
  /** Full custom command line for any other MT5 MCP server. */
  customCommand: string;
  timeout: number;
}

export const DEFAULT_MT5_FORM: Mt5ConnectionForm = {
  mode: 'local',
  extensionName: MT5_DEFAULT_EXTENSION_NAME,
  terminalPath: '',
  packageVersion: '',
  remoteUrl: 'http://192.168.1.10:8080/mcp',
  customCommand: 'uvx mt5-mcp',
  timeout: 120,
};

function splitCommand(command: string): { cmd: string; args: string[] } {
  const parts = command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const clean = parts.map((p) => p.replace(/^["'](.*)["']$/, '$1'));
  return { cmd: clean[0] ?? '', args: clean.slice(1) };
}

export function buildMt5Extension(form: Mt5ConnectionForm): ExtensionConfig {
  const description =
    'MetaTrader 5 terminal access: account, quotes, candles, positions, orders and order execution.';
  if (form.mode === 'remote') {
    return {
      type: 'streamable_http',
      name: form.extensionName,
      description,
      uri: form.remoteUrl.trim(),
      timeout: form.timeout,
    };
  }
  if (form.mode === 'custom') {
    const { cmd, args } = splitCommand(form.customCommand);
    return {
      type: 'stdio',
      name: form.extensionName,
      description,
      cmd,
      args,
      timeout: form.timeout,
    };
  }
  const pkg = form.packageVersion.trim()
    ? `metatrader-mcp-server==${form.packageVersion.trim()}`
    : 'metatrader-mcp-server';
  const args = [
    'run',
    '--no-project',
    '--quiet',
    '--with',
    pkg,
    'python',
    '-c',
    LAUNCHER,
    '--transport',
    'stdio',
  ];
  if (form.terminalPath.trim()) args.push('--path', form.terminalPath.trim());
  return {
    type: 'stdio',
    name: form.extensionName,
    description,
    cmd: 'uv',
    args,
    env_keys: [MT5_SECRET_KEYS.login, MT5_SECRET_KEYS.password, MT5_SECRET_KEYS.server],
    timeout: form.timeout,
  };
}
