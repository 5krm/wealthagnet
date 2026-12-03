import { describe, expect, it } from 'vitest';
import { buildAgentRecipe, resolveAgentExtensions } from './launchAgent';
import { BUILTIN_AGENTS } from './builtinAgents';
import { DEFAULT_MANDATE, type Mandate } from '../mandate';
import { buildMt5Extension, DEFAULT_MT5_FORM } from '../market/mt5Connection';
import { MT5_READ_ONLY_TOOLS } from '../market/mt5Bridge';
import type { FixedExtensionEntry } from '../../components/ConfigContext';

const mt5: FixedExtensionEntry = {
  ...buildMt5Extension(DEFAULT_MT5_FORM),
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

  it('keeps MT5 credentials out of the command line', () => {
    const ext = buildMt5Extension(DEFAULT_MT5_FORM);
    expect(ext.type).toBe('stdio');
    if (ext.type === 'stdio') {
      expect(ext.args?.join(' ')).not.toMatch(/--password/);
      expect(ext.env_keys).toEqual(['MT5_LOGIN', 'MT5_PASSWORD', 'MT5_SERVER']);
    }
  });
});
