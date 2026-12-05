import { describe, expect, it } from 'vitest';
import { buildAgentRecipe, resolveAgentExtensions } from './launchAgent';
import { BUILTIN_AGENTS } from './builtinAgents';
import { DEFAULT_MANDATE, type Mandate } from '../mandate';
import { buildMt5Extension } from '../market/mt5Connection';
import { DEFAULT_MT5_LINK_SETTINGS } from '../../mt5/types';
import { MT5_READ_ONLY_TOOLS } from '../market/mt5Bridge';
import type { FixedExtensionEntry } from '../../components/ConfigContext';

const settings = {
  ...DEFAULT_MT5_LINK_SETTINGS,
  projectDir: 'C:\\Users\\msi\\Documents\\ChatGPT\\MCP for M5T',
  login: '6425457',
  server: 'Headway-Demo',
};
const mt5: FixedExtensionEntry = {
  ...buildMt5Extension(settings, { hasPassword: true }),
  enabled: true,
} as FixedExtensionEntry;
const agent = (id: string) => BUILTIN_AGENTS.find((a) => a.id === id)!;
const ctx = (mode: Mandate['mode']) => ({
  mandate: { ...DEFAULT_MANDATE, mode, approvedAccount: '123' },
  extensions: [mt5],
  mt5ExtensionName: 'metatrader5',
});

describe('agent recipes', () => {
  it('restricts MT5 to read-only tools outside live mode, even for execution agents', () => {
    const { extensions, enforcedReadOnly } = resolveAgentExtensions(
      agent('jinai-gold'),
      ctx('simulation')
    );
    const ext = extensions.find((e) => e.name === 'metatrader5');
    expect(enforcedReadOnly).toBe(true);
    expect(ext?.available_tools).toEqual(MT5_READ_ONLY_TOOLS);
    expect(MT5_READ_ONLY_TOOLS).not.toContain('place_market_order');
  });

  it('never gives analysis agents order tools, even in live mode', () => {
    const { extensions } = resolveAgentExtensions(agent('market-analyst'), ctx('live'));
    expect(extensions.find((e) => e.name === 'metatrader5')?.available_tools).toEqual(
      MT5_READ_ONLY_TOOLS
    );
  });

  it('gives execution agents the full MT5 toolset only in live mode', () => {
    const { extensions, enforcedReadOnly } = resolveAgentExtensions(
      agent('execution-officer'),
      ctx('live')
    );
    expect(enforcedReadOnly).toBe(false);
    expect(extensions.find((e) => e.name === 'metatrader5')?.available_tools).toBeUndefined();
  });

  it('warns instead of failing when the MT5 extension is missing', () => {
    const { warnings } = resolveAgentExtensions(agent('jinai-gold'), {
      ...ctx('analysis'),
      extensions: [],
    });
    expect(warnings[0]).toMatch(/not configured/);
  });

  it('embeds the mandate and escapes template syntax in instructions', () => {
    const a = { ...agent('journal-coach'), instructions: 'Use {{ var }} literally' };
    const recipe = buildAgentRecipe(a, ctx('analysis'));
    expect(recipe.instructions).toContain('{ { var }}');
    expect(recipe.instructions).toContain('123');
    expect(recipe.settings?.temperature).toBe(a.temperature);
  });

  it('registers metatrader5-local-mcp through uv with credentials only in env_keys', () => {
    const ext = buildMt5Extension(settings, { hasPassword: true });
    expect(ext.type).toBe('stdio');
    if (ext.type === 'stdio') {
      expect(ext.name).toBe('metatrader5');
      expect(ext.cmd).toBe('uv');
      expect(ext.args).toEqual([
        '--directory',
        'C:\\Users\\msi\\Documents\\ChatGPT\\MCP for M5T',
        'run',
        '--locked',
        'mt5-mcp',
      ]);
      expect(ext.timeout).toBe(120);
      expect(ext.envs).toEqual({});
      expect(ext.args?.join(' ')).not.toMatch(/password/i);
      expect(ext.env_keys).toEqual(['MT5_LOGIN', 'MT5_PASSWORD', 'MT5_SERVER']);
    }
  });

  it('lists only saved env keys (no password with the active terminal account)', () => {
    const ext = buildMt5Extension(
      { ...settings, useActiveAccount: true, tradeMode: 'demo' },
      { hasPassword: true }
    );
    if (ext.type === 'stdio') {
      expect(ext.env_keys).toEqual([
        'MT5_TRADE_MODE',
        'MT5_LOGIN',
        'MT5_SERVER',
        'MT5_USE_ACTIVE_ACCOUNT',
      ]);
    }
  });
});
