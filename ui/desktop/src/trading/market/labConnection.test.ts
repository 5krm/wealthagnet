import { describe, expect, it } from 'vitest';
import {
  buildLabExtension,
  DEFAULT_LAB_FORM,
  isLocalPath,
  LAB_EXTENSION_NAME,
} from './labConnection';
import { resolveAgentExtensions } from '../agents/launchAgent';
import { BUILTIN_AGENTS } from '../agents/builtinAgents';
import { DEFAULT_MANDATE } from '../mandate';
import type { FixedExtensionEntry } from '../../components/ConfigContext';

describe('WealthLab extension', () => {
  it('installs from git with uvx and shares the MT5 keychain secrets', () => {
    const ext = buildLabExtension(DEFAULT_LAB_FORM);
    expect(ext.type).toBe('stdio');
    if (ext.type === 'stdio') {
      expect(ext.cmd).toBe('uvx');
      expect(ext.args).toEqual(['--from', DEFAULT_LAB_FORM.source, 'wealthlab', 'mcp']);
      expect(ext.env_keys).toEqual(['MT5_LOGIN', 'MT5_PASSWORD', 'MT5_SERVER']);
    }
  });

  it('runs a local checkout with uv run --directory and passes the terminal path', () => {
    const ext = buildLabExtension({
      ...DEFAULT_LAB_FORM,
      source: 'C:\\Users\\me\\wealthagnet\\trading-lab',
      terminalPath: 'C:\\MT5\\terminal64.exe',
    });
    if (ext.type === 'stdio') {
      expect(ext.cmd).toBe('uv');
      expect(ext.args).toEqual([
        'run',
        '--directory',
        'C:\\Users\\me\\wealthagnet\\trading-lab',
        'wealthlab',
        'mcp',
        '--mt5-path',
        'C:\\MT5\\terminal64.exe',
      ]);
    }
  });

  it('detects local paths', () => {
    expect(isLocalPath('/home/me/trading-lab')).toBe(true);
    expect(isLocalPath('D:/lab')).toBe(true);
    expect(isLocalPath('git+https://github.com/x/y')).toBe(false);
  });

  it('is attached to agents that use the lab, and warns when missing', () => {
    const jinai = BUILTIN_AGENTS.find((a) => a.id === 'jinai-gold')!;
    const lab = { ...buildLabExtension(DEFAULT_LAB_FORM), enabled: true } as FixedExtensionEntry;
    const base = { mandate: DEFAULT_MANDATE, mt5ExtensionName: 'metatrader5' };
    const withLab = resolveAgentExtensions(jinai, { ...base, extensions: [lab] });
    expect(withLab.extensions.some((e) => e.name === LAB_EXTENSION_NAME)).toBe(true);
    const without = resolveAgentExtensions(jinai, { ...base, extensions: [] });
    expect(without.warnings.some((w) => w.includes('WealthLab'))).toBe(true);
  });

  it('every built-in agent loads the validated playbook skill and the lab', () => {
    for (const a of BUILTIN_AGENTS) {
      expect(a.useLab).toBe(true);
      if (a.id !== 'news-sentinel') expect(a.skills).toContain('gold-validated-playbook');
    }
    expect(BUILTIN_AGENTS.find((a) => a.id === 'quant-coach')?.access).toBe('read');
  });
});
