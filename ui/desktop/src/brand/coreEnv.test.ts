import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyBrandEnvAliases,
  legacyDirs,
  migrateLegacyData,
  prepareCoreEnvironment,
} from './coreEnv';
import type { Env } from './coreEnv';

describe('brand env aliases', () => {
  it('maps WEALTHAGENT_* to engine variables without overriding explicit ones', () => {
    const env: Env = {
      WEALTHAGENT_PROVIDER: 'openai',
      WEALTHAGENT_MODEL: 'gpt',
      GOOSE_MODEL: 'explicit',
      WEALTHAGENT_PREVIEW: '1',
      WEALTHAGENT_LLAMA_SERVER: '/x',
    };
    const mapped = applyBrandEnvAliases(env);
    expect(env.GOOSE_PROVIDER).toBe('openai');
    expect(env.GOOSE_MODEL).toBe('explicit');
    expect(env.GOOSE_PREVIEW).toBeUndefined();
    expect(env.GOOSE_LLAMA_SERVER).toBeUndefined();
    expect(mapped).toEqual(['GOOSE_PROVIDER']);
  });

  it('knows the 1.x folders per platform', () => {
    expect(
      legacyDirs('win32', 'C:\\Users\\a', { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' })?.config
    ).toContain(path.join('Block', 'goose', 'config'));
    expect(legacyDirs('linux', '/home/a', {})?.data).toBe('/home/a/.local/share/goose');
    expect(legacyDirs('linux', '/home/a', { XDG_CONFIG_HOME: '/cfg' })?.config).toBe('/cfg/goose');
  });
});

describe('core data folder', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-core-'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const legacy = () => {
    const config = path.join(tmp, 'old', 'config');
    const data = path.join(tmp, 'old', 'data');
    fs.mkdirSync(path.join(config, 'custom_providers'), { recursive: true });
    fs.mkdirSync(path.join(data, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(config, 'config.yaml'), 'GOOSE_PROVIDER: openai\n');
    fs.writeFileSync(path.join(config, 'custom_providers', 'p.json'), '{}');
    fs.writeFileSync(path.join(data, 'sessions', 'sessions.db'), 'db');
    return { config, data };
  };

  it('copies 1.x settings once into a fresh core folder', () => {
    const core = path.join(tmp, 'user', 'core');
    expect(migrateLegacyData(core, legacy())).toBe(3);
    expect(fs.readFileSync(path.join(core, 'config', 'config.yaml'), 'utf8')).toContain('openai');
    expect(fs.existsSync(path.join(core, 'data', 'sessions', 'sessions.db'))).toBe(true);
    fs.writeFileSync(path.join(core, 'config', 'config.yaml'), 'changed');
    expect(migrateLegacyData(core, legacy())).toBe(0);
    expect(fs.readFileSync(path.join(core, 'config', 'config.yaml'), 'utf8')).toBe('changed');
  });

  it('never overwrites an existing 2.x config', () => {
    const core = path.join(tmp, 'core');
    fs.mkdirSync(path.join(core, 'config'), { recursive: true });
    fs.writeFileSync(path.join(core, 'config', 'config.yaml'), 'mine');
    expect(migrateLegacyData(core, legacy())).toBe(0);
    expect(fs.readFileSync(path.join(core, 'config', 'config.yaml'), 'utf8')).toBe('mine');
  });

  it('points the engine at <userData>/core unless a root is set', () => {
    const env: Env = { XDG_CONFIG_HOME: path.join(tmp, 'none') };
    const res = prepareCoreEnvironment({
      env,
      userDataDir: path.join(tmp, 'ud'),
      home: tmp,
      platform: 'linux',
    });
    expect(res.coreRoot).toBe(path.join(tmp, 'ud', 'core'));
    expect(env.GOOSE_PATH_ROOT).toBe(res.coreRoot);
    const env2: Env = { WEALTHAGENT_PATH_ROOT: '/custom/root' };
    const res2 = prepareCoreEnvironment({
      env: env2,
      userDataDir: path.join(tmp, 'ud'),
      home: tmp,
      platform: 'linux',
    });
    expect(res2.coreRoot).toBe('/custom/root');
    expect(env2.GOOSE_PATH_ROOT).toBe('/custom/root');
  });
});
