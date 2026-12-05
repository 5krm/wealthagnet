import type { ExtensionConfig } from '../../types/extensions';
import { serverEnv, splitCommand, uvArgs } from '../../mt5/launch';
import type { Mt5LinkSettings } from '../../mt5/types';

/**
 * Agent-side registration of the MetaTrader 5 MCP server (metatrader5-local-mcp).
 *
 * The dashboard talks to the server through the main-process link; agents get the
 * same server as a stdio extension:
 *
 *   uv --directory "<project>" run --locked mt5-mcp
 *
 * Values are injected as environment variables from the keychain (env_keys). Only keys
 * that are actually saved are listed — a listed key without a value makes the whole
 * extension fail to load (e.g. MT5_PASSWORD with MT5_USE_ACTIVE_ACCOUNT=true).
 */
export const MT5_SECRET_KEYS = {
  login: 'MT5_LOGIN',
  password: 'MT5_PASSWORD',
  server: 'MT5_SERVER',
} as const;

/** Every server variable the connection panel can manage. */
export const MT5_ENV_KEYS = [
  'MT5_TRADE_MODE',
  'MT5_LOGIN',
  'MT5_PASSWORD',
  'MT5_SERVER',
  'MT5_USE_ACTIVE_ACCOUNT',
  'MT5_TERMINAL_PATH',
  'MT5_TIMEOUT_MS',
  'MT5_MARKET_TIME_OFFSET_MINUTES',
  'MT5_ENV_FILE',
] as const;

export const MT5_EXTENSION_DESCRIPTION =
  'MetaTrader 5 terminal access: account, quotes, candles, positions, orders and order execution.';

export interface AgentExtensionOptions {
  /** A password is stored for agents (keychain secret MT5_PASSWORD). */
  hasPassword: boolean;
  /** uv executable resolved by the main process. */
  uvCommand?: string;
}

/** env_keys for the agent extension: only variables that have a value. */
export function agentEnvKeys(s: Mt5LinkSettings, hasPassword: boolean): string[] {
  const keys = Object.keys(serverEnv(s));
  if (hasPassword && !s.useActiveAccount) keys.push(MT5_SECRET_KEYS.password);
  return MT5_ENV_KEYS.filter((k) => keys.includes(k));
}

export function buildMt5Extension(
  s: Mt5LinkSettings,
  opts: AgentExtensionOptions
): ExtensionConfig {
  const name = s.extensionName.trim() || 'metatrader5';
  const timeout = Math.max(10, s.timeoutSec || 120);
  if (s.mode === 'remote') {
    return {
      type: 'streamable_http',
      name,
      description: MT5_EXTENSION_DESCRIPTION,
      uri: s.remoteUrl.trim(),
      timeout,
    };
  }
  const env_keys = agentEnvKeys(s, opts.hasPassword);
  if (s.mode === 'custom') {
    const { cmd, args } = splitCommand(s.customCommand);
    return {
      type: 'stdio',
      name,
      description: MT5_EXTENSION_DESCRIPTION,
      cmd,
      args,
      envs: {},
      env_keys,
      timeout,
    };
  }
  const uv = s.uvPath.trim() || (opts.uvCommand && opts.uvCommand !== 'uv' ? opts.uvCommand : 'uv');
  return {
    type: 'stdio',
    name,
    description: MT5_EXTENSION_DESCRIPTION,
    cmd: uv,
    args: uvArgs(s),
    envs: {},
    env_keys,
    timeout,
  };
}
