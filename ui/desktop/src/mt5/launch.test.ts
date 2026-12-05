import { describe, expect, it } from 'vitest';
import { buildLaunch, resolveUv, serverEnv, settingsProblem, splitCommand, uvArgs } from './launch';
import { parseToolResult } from './result';
import { DEFAULT_MT5_LINK_SETTINGS, type Mt5LinkSettings } from './types';

const userDir = 'C:\\Users\\msi\\Documents\\ChatGPT\\MCP for M5T';
const s = (patch: Partial<Mt5LinkSettings> = {}): Mt5LinkSettings => ({
  ...DEFAULT_MT5_LINK_SETTINGS,
  projectDir: userDir,
  ...patch,
});

describe('MT5 launch', () => {
  it('builds the metatrader5-local-mcp command', () => {
    expect(uvArgs(s())).toEqual(['--directory', userDir, 'run', '--locked', 'mt5-mcp']);
    expect(uvArgs(s({ locked: false, script: 'my-mt5' }))).toEqual([
      '--directory',
      userDir,
      'run',
      'my-mt5',
    ]);
    const launch = buildLaunch(s(), null, { PATH: '/bin' }, 'uv');
    expect(launch.command).toBe('uv');
    expect(launch.commandLine).toBe(`uv --directory "${userDir}" run --locked mt5-mcp`);
    expect(launch.env.PATH).toBe('/bin');
    expect(launch.env.PYTHONUNBUFFERED).toBe('1');
  });

  it('passes only configured server variables and never puts the password on the command line', () => {
    expect(serverEnv(s())).toEqual({});
    const full = s({
      tradeMode: 'demo',
      login: '6425457',
      server: 'Headway-Demo',
      terminalPath: 'C:\\MT5\\terminal64.exe',
      terminalTimeoutMs: '60000',
      marketTimeOffsetMinutes: '120',
      envFile: 'C:\\mt5.env',
    });
    const launch = buildLaunch(full, 'secret', {}, 'uv');
    expect(launch.env).toMatchObject({
      MT5_TRADE_MODE: 'demo',
      MT5_LOGIN: '6425457',
      MT5_SERVER: 'Headway-Demo',
      MT5_PASSWORD: 'secret',
      MT5_TERMINAL_PATH: 'C:\\MT5\\terminal64.exe',
      MT5_TIMEOUT_MS: '60000',
      MT5_MARKET_TIME_OFFSET_MINUTES: '120',
      MT5_ENV_FILE: 'C:\\mt5.env',
    });
    expect(launch.commandLine).not.toContain('secret');
    const active = buildLaunch(full, 'secret', {}, 'uv');
    expect(active.env.MT5_USE_ACTIVE_ACCOUNT).toBeUndefined();
    const withActive = buildLaunch({ ...full, useActiveAccount: true }, 'secret', {}, 'uv');
    expect(withActive.env.MT5_USE_ACTIVE_ACCOUNT).toBe('true');
    expect(withActive.env.MT5_PASSWORD).toBeUndefined();
  });

  it('finds uv in the usual Windows install folders', () => {
    const found = resolveUv('', {
      platform: 'win32',
      env: { USERPROFILE: 'C:\\Users\\msi', LOCALAPPDATA: 'C:\\Users\\msi\\AppData\\Local' },
      homedir: 'C:\\Users\\msi',
      exists: (p) => p === 'C:\\Users\\msi\\.local\\bin\\uv.exe',
    });
    expect(found).toBe('C:\\Users\\msi\\.local\\bin\\uv.exe');
    expect(
      resolveUv('', { platform: 'win32', env: {}, homedir: 'C:\\Users\\x', exists: () => false })
    ).toBe('uv');
    expect(
      resolveUv('', {
        platform: 'win32',
        env: {},
        homedir: 'C:\\Users\\x',
        bundledBinDir: 'C:\\Program Files\\WealthAgent\\resources\\bin',
        exists: (p) => p.endsWith('resources\\bin\\uv.exe'),
      })
    ).toBe('C:\\Program Files\\WealthAgent\\resources\\bin\\uv.exe');
    expect(
      resolveUv('D:\\tools\\uv.exe', {
        platform: 'win32',
        env: {},
        homedir: '',
        exists: () => false,
      })
    ).toBe('D:\\tools\\uv.exe');
  });

  it('validates settings', () => {
    expect(settingsProblem(s({ projectDir: '' }))).toMatch(/project/);
    expect(settingsProblem(s())).toBe('');
    expect(settingsProblem(s({ mode: 'remote', remoteUrl: 'nope' }))).toMatch(/URL/);
    expect(settingsProblem(s({ mode: 'custom', customCommand: ' ' }))).toMatch(/command/);
    expect(splitCommand('uv --directory "C:\\a b" run mt5-mcp')).toEqual({
      cmd: 'uv',
      args: ['--directory', 'C:\\a b', 'run', 'mt5-mcp'],
    });
  });
});

describe('parseToolResult', () => {
  it('prefers structured content and unwraps {result}', () => {
    expect(parseToolResult({ structuredContent: { result: [1, 2] } }).data).toEqual([1, 2]);
    expect(parseToolResult({ content: [{ type: 'text', text: '{"bid":1}' }] }).data).toEqual({
      bid: 1,
    });
  });

  it('turns isError and ok:false envelopes into the real error message', () => {
    expect(
      parseToolResult({ isError: true, content: [{ type: 'text', text: 'MT5 closed' }] }).error
    ).toBe('MT5 closed');
    expect(
      parseToolResult({
        content: [{ type: 'text', text: '{"ok":false,"error":{"message":"GOOSE_MODEL missing"}}' }],
      }).error
    ).toBe('GOOSE_MODEL missing');
  });
});
