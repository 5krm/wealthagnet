/** Main-process wiring for the Local AI page (folder picker, model scan, server control). */
import { BrowserWindow, dialog, ipcMain, shell, app } from 'electron';
import type { OpenDialogOptions } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { LlamaServerManager } from './llamaServer';
import { isProjectorFile, scanModels } from './scan';
import { readdirSync } from 'node:fs';
import type { LocalAiSettings, LocalAiState } from './types';

let manager: LlamaServerManager | null = null;

export function getLocalAiManager(): LlamaServerManager | null {
  return manager;
}

function broadcast(channel: string, payload: unknown) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

export function registerLocalAi(log: (msg: string) => void): LlamaServerManager {
  manager = new LlamaServerManager({
    resourcesPath: process.resourcesPath,
    isPackaged: app.isPackaged,
    appRoot: app.getAppPath(),
    userDataDir: app.getPath('userData'),
    log,
  });
  const m = manager;
  m.on('status', (s) => broadcast('local-ai:status', s));
  let pending: string[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  m.on('log', (lines: string[]) => {
    pending.push(...lines);
    if (!timer) {
      timer = setTimeout(() => {
        broadcast('local-ai:log', pending);
        pending = [];
        timer = null;
      }, 250);
    }
  });

  const state = (): LocalAiState => {
    const { apiKey: _hidden, ...settings } = m.getSettings();
    return {
      settings: { ...settings, apiKey: '' },
      status: m.getStatus(),
      runtime: m.runtimeInfo(),
    };
  };

  ipcMain.handle('local-ai:get-state', () => state());
  ipcMain.handle('local-ai:get-logs', () => m.getLogs());
  ipcMain.handle('local-ai:save-settings', async (_e, patch: Partial<LocalAiSettings>) => {
    await m.saveSettings(patch ?? {});
    return state();
  });
  ipcMain.handle('local-ai:choose-dir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const current = m.getSettings().modelsDir;
    const opts: OpenDialogOptions = {
      title: 'Choose the folder that contains your GGUF models',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: current && existsSync(current) ? current : app.getPath('home'),
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return state();
    await m.saveSettings({ modelsDir: res.filePaths[0] });
    return state();
  });
  ipcMain.handle('local-ai:choose-server-binary', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const opts: OpenDialogOptions = {
      title: 'Choose a llama-server executable',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'llama-server', extensions: ['exe'] }] : [],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (!res.canceled && res.filePaths[0])
      await m.saveSettings({ customServerPath: res.filePaths[0] });
    return state();
  });
  ipcMain.handle('local-ai:scan', async () => {
    const dir = m.getSettings().modelsDir;
    if (!dir || !existsSync(dir)) return [];
    return scanModels(dir);
  });
  ipcMain.handle('local-ai:open-dir', async () => {
    const dir = m.getSettings().modelsDir;
    if (dir && existsSync(dir)) await shell.openPath(dir);
  });
  ipcMain.handle('local-ai:start', async (_e, modelPath: string) => {
    const dir = m.getSettings().modelsDir;
    // only models inside the chosen folder (or the last model) may be launched from the renderer
    const resolved = path.resolve(modelPath);
    const inside = dir && resolved.startsWith(path.resolve(dir) + path.sep);
    if (!inside && resolved !== m.getSettings().lastModelPath)
      throw new Error('Model is outside the models folder');
    try {
      await m.start(resolved, findProjector(resolved));
    } catch (e) {
      log(`[local-ai] start failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return state();
  });
  ipcMain.handle('local-ai:stop', async () => {
    await m.stop();
    return state();
  });
  // The provider config lives in the agent backend; the renderer registers it and needs the key.
  ipcMain.handle('local-ai:connection', () => {
    const s = m.getStatus();
    if (s.phase !== 'ready' || !s.baseUrl) return null;
    return { baseUrl: s.baseUrl, model: s.modelAlias, apiKey: m.getSettings().apiKey };
  });

  app.on('before-quit', () => m.killNow());
  return m;
}

function findProjector(modelPath: string): string | undefined {
  try {
    const dir = path.dirname(modelPath);
    const hit = readdirSync(dir).find(
      (f) => f.toLowerCase().endsWith('.gguf') && isProjectorFile(f)
    );
    return hit ? path.join(dir, hit) : undefined;
  } catch {
    return undefined;
  }
}

/** Start the last model on launch when the user enabled auto-start. */
export async function autoStartLocalAi(): Promise<void> {
  const m = manager;
  if (!m) return;
  const s = m.getSettings();
  if (s.autoStart && s.lastModelPath && existsSync(s.lastModelPath)) {
    try {
      await m.start(s.lastModelPath, findProjector(s.lastModelPath));
    } catch {
      /* status carries the error */
    }
  }
}
