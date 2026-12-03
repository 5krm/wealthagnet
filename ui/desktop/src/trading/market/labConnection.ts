import type { ExtensionConfig } from '../../types/extensions';
import { MT5_SECRET_KEYS } from './mt5Connection';

/**
 * WealthLab (trading-lab/ in this repo): the trained gold playbook, walk-forward
 * backtests and deterministic risk / Akram-guard maths, served as an MCP server.
 * It exposes no order-sending tools.
 */
export const LAB_EXTENSION_NAME = 'wealthlab';
export const DEFAULT_LAB_SOURCE =
  'git+https://github.com/5krm/wealthagnet#subdirectory=trading-lab';

export interface LabConnectionForm {
  /** A pip/uv source (git URL, package spec) or a local path to the trading-lab folder. */
  source: string;
  /** Optional terminal64.exe path, used for live scans. */
  terminalPath: string;
  timeout: number;
}

export const DEFAULT_LAB_FORM: LabConnectionForm = {
  source: DEFAULT_LAB_SOURCE,
  terminalPath: '',
  timeout: 300,
};

export function isLocalPath(source: string): boolean {
  const s = source.trim();
  return /^[a-zA-Z]:[\\/]/.test(s) || s.startsWith('/') || s.startsWith('.') || s.startsWith('~');
}

export function buildLabExtension(form: LabConnectionForm): ExtensionConfig {
  const source = form.source.trim() || DEFAULT_LAB_SOURCE;
  const tail = ['mcp'];
  if (form.terminalPath.trim()) tail.push('--mt5-path', form.terminalPath.trim());
  const local = isLocalPath(source);
  return {
    type: 'stdio',
    name: LAB_EXTENSION_NAME,
    description:
      'WealthLab: validated XAUUSD playbook scans, backtests, position sizing and Akram guard decisions (no order tools).',
    cmd: local ? 'uv' : 'uvx',
    args: local
      ? ['run', '--directory', source, 'wealthlab', ...tail]
      : ['--from', source, 'wealthlab', ...tail],
    // Same keychain secrets as the MT5 connection, for live scans and broker-exact sizing.
    env_keys: [MT5_SECRET_KEYS.login, MT5_SECRET_KEYS.password, MT5_SECRET_KEYS.server],
    timeout: form.timeout,
  };
}
