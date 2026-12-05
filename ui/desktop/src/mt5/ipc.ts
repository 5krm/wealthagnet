/** Main-process IPC for the direct MetaTrader 5 link. */
import { BrowserWindow, app, dialog, ipcMain, safeStorage } from 'electron';
import type { OpenDialogOptions } from 'electron';
import path from 'node:path';
import { Mt5LinkService } from './service';
import type { Mt5LinkSettings } from './types';

let service: Mt5LinkService | null = null;

export function getMt5Service(): Mt5LinkService | null {
  return service;
}

function broadcast(channel: string, payload: unknown) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

export function registerMt5Link(
  log: (msg: string) => void,
  resolvePath?: () => Promise<string | null>
): Mt5LinkService {
  service = new Mt5LinkService({
    userDataDir: app.getPath('userData'),
    secretBox: {
      isEncryptionAvailable: () => {
        try {
          return safeStorage.isEncryptionAvailable();
        } catch {
          return false;
        }
      },
      encryptString: (p) => safeStorage.encryptString(p),
      decryptString: (b) => safeStorage.decryptString(b),
    },
    log,
    resolvePath,
    bundledBinDir: app.isPackaged
      ? path.join(process.resourcesPath, 'bin')
      : path.join(app.getAppPath(), 'src', 'bin'),
  });
  const s = service;
  s.on('status', (status) => broadcast('mt5:status', status));

  ipcMain.handle('mt5:get-state', () => s.getState());
  ipcMain.handle('mt5:get-logs', () => s.getLogs());
  ipcMain.handle(
    'mt5:save-settings',
    async (_e, patch: Partial<Mt5LinkSettings>, password?: string | null) => {
      await s.saveSettings(patch ?? {}, password);
      return s.getState();
    }
  );
  ipcMain.handle('mt5:connect', async () => {
    try {
      await s.connect();
    } catch {
      /* error is in the status */
    }
    return s.getState();
  });
  ipcMain.handle('mt5:disconnect', async () => {
    await s.disconnect();
    return s.getState();
  });
  ipcMain.handle(
    'mt5:call',
    (_e, tool: string, args?: Record<string, unknown>, timeoutMs?: number) =>
      s.call(String(tool), args ?? {}, typeof timeoutMs === 'number' ? timeoutMs : undefined)
  );
  ipcMain.handle('mt5:diagnose', () => s.diagnose());
  ipcMain.handle('mt5:choose-project-dir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const opts: OpenDialogOptions = {
      title: 'Choose the metatrader5-local-mcp project folder (contains pyproject.toml)',
      properties: ['openDirectory'],
      defaultPath: s.getSettings().projectDir || app.getPath('documents'),
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  ipcMain.handle('mt5:choose-file', async (event, kind: 'uv' | 'terminal' | 'env') => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const isWin = process.platform === 'win32';
    const opts: OpenDialogOptions = {
      title:
        kind === 'uv'
          ? 'Choose the uv executable'
          : kind === 'terminal'
            ? 'Choose terminal64.exe'
            : 'Choose the .env file',
      properties: ['openFile'],
      filters:
        kind === 'env' || !isWin
          ? []
          : [{ name: kind === 'uv' ? 'uv' : 'MetaTrader 5', extensions: ['exe'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  if (s.getSettings().autoConnect && s.isConfigured()) {
    void s.connect().catch(() => undefined);
  }
  app.on('before-quit', () => {
    void s.disconnect();
  });
  return s;
}
