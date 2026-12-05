import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Mt5LinkService, type SecretBox } from './service';
import { writeTestServer } from './testServerScript';

const script = writeTestServer();
const services: Mt5LinkService[] = [];

const box: SecretBox = {
  isEncryptionAvailable: () => true,
  encryptString: (p) => Buffer.from(`enc:${p}`),
  decryptString: (b) => b.toString().replace(/^enc:/, ''),
};

function make(dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-link-'))) {
  const svc = new Mt5LinkService({ userDataDir: dir, secretBox: box, log: () => undefined });
  services.push(svc);
  return { svc, dir };
}

const command = `"${process.execPath}" "${script}"`;

afterEach(async () => {
  await Promise.all(services.splice(0).map((s) => s.disconnect()));
});

describe('Mt5LinkService', () => {
  it('refuses to start without a project folder and says why', async () => {
    const { svc } = make();
    await expect(svc.connect()).rejects.toThrow(/project/);
    expect(svc.getStatus()).toMatchObject({ phase: 'error' });
    expect(svc.getStatus().error).toMatch(/pyproject\.toml/);
  });

  it('connects, passes MT5_* variables and the encrypted password, and calls tools', async () => {
    const { svc, dir } = make();
    await svc.saveSettings(
      { mode: 'custom', customCommand: command, login: '6425457', tradeMode: 'demo' },
      'hunter2'
    );
    expect(fs.readFileSync(path.join(dir, 'mt5-link.secret'), 'utf8')).not.toContain('hunter2');
    expect(fs.readFileSync(path.join(dir, 'mt5-link.json'), 'utf8')).not.toContain('hunter2');
    await svc.connect();
    const state = svc.getState();
    expect(state.status.phase).toBe('ready');
    expect(state.status.hasPassword).toBe(true);
    expect(state.tools.find((t) => t.name === 'mt5_bars')?.params).toEqual([
      'symbol',
      'timeframe',
      'count',
    ]);
    const res = await svc.call('mt5_status');
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      env_login: '6425457',
      env_password: 'set',
      trade_mode: 'demo',
    });

    // Settings and password survive a restart.
    const again = make(dir).svc;
    expect(again.getSettings().login).toBe('6425457');
    expect(again.getStatus().hasPassword).toBe(true);
  });

  it('serialises calls and reconnects after the server stops', async () => {
    const { svc } = make();
    await svc.saveSettings({ mode: 'custom', customCommand: command });
    await svc.connect();
    const results = await Promise.all([svc.call('mt5_status'), svc.call('mt5_status')]);
    const counts = results.map((r) => (r.data as { calls: number }).calls).sort();
    expect(counts).toEqual([1, 2]);
    await svc.disconnect();
    const after = await svc.call('mt5_status');
    expect(after.ok).toBe(true);
    expect(svc.getStatus().phase).toBe('ready');
  });

  it('shows the real startup error from stderr', async () => {
    const { svc } = make();
    await svc.saveSettings({
      mode: 'custom',
      customCommand: `"${process.execPath}" -e "process.stderr.write('ModuleNotFoundError: No module named MetaTrader5'); process.exit(1)"`,
    });
    await expect(svc.connect()).rejects.toThrow(/MetaTrader5/);
    expect(svc.getStatus().error).toMatch(/No module named MetaTrader5/);
  });

  it('diagnoses a working server step by step', async () => {
    const { svc } = make();
    await svc.saveSettings({ mode: 'custom', customCommand: command });
    const report = await svc.diagnose();
    expect(report.steps.map((s) => s.id)).toEqual(['settings', 'handshake', 'tools', 'terminal']);
    expect(report.ok).toBe(true);
    expect(report.steps.find((s) => s.id === 'terminal')?.detail).toContain('Headway-Demo');
  });

  it('flags a missing uv.lock when --locked is on', async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-proj-'));
    fs.writeFileSync(path.join(project, 'pyproject.toml'), '[project]\nname="x"\n');
    const { svc } = make();
    await svc.saveSettings({ mode: 'local', projectDir: project, locked: true });
    const report = await svc.diagnose();
    expect(report.ok).toBe(false);
    expect(report.steps.find((s) => s.id === 'project')?.detail).toMatch(/uv\.lock/);
  });
});
