/**
 * Browser preview shim for the WealthAgent desktop renderer.
 *
 * The real app runs inside Electron, where `preload.ts` exposes `window.electron`
 * and `window.appConfig`. This file provides inert stand-ins so the renderer can
 * be opened in a normal browser for UI/UX work (`pnpm run preview:web`).
 *
 * There is no agent backend in this mode: any call that needs `goose serve`
 * (chat, MCP tools, providers) fails fast, and the trading dashboard falls back
 * to its built-in simulation feed. Never ship this file in the Electron build.
 */
import { defaultSettings } from '../src/utils/settings';

type AnyFn = (...args: unknown[]) => unknown;

// Same landing behaviour as the Electron main process: plain windows open on the dashboard.
if (!window.location.hash || window.location.hash === '#/' || window.location.hash === '#') {
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${window.location.search}#/dashboard`
  );
}

const SETTINGS_PREFIX = 'wealthagent.preview.setting.';

function readSetting(key: string): unknown {
  const raw = window.localStorage.getItem(SETTINGS_PREFIX + key);
  if (raw !== null) {
    try {
      return JSON.parse(raw);
    } catch {
      /* fall through to defaults */
    }
  }
  return (defaultSettings as unknown as Record<string, unknown>)[key];
}

const previewConfig: Record<string, unknown> = {
  GOOSE_VERSION: 'preview',
  GOOSE_WORKING_DIR: '/preview',
  WEALTHAGENT_PREVIEW: true,
};

const explicit: Record<string, unknown> = {
  platform: 'linux',
  arch: 'x64',
  reactReady: () => undefined,
  getConfig: () => previewConfig,
  getVersion: () => 'preview',
  getSetting: async (key: unknown) => readSetting(String(key)),
  setSetting: async (key: unknown, value: unknown) => {
    window.localStorage.setItem(SETTINGS_PREFIX + String(key), JSON.stringify(value));
  },
  // No backend in preview: reject so ACP callers surface a clean "offline" state.
  getAcpConnectionInfo: async () => {
    throw new Error('Agent backend is not available in browser preview mode');
  },
  getAcpUrl: async () => null,
  getSecretKey: async () => null,
  on: () => undefined,
  off: () => undefined,
  emit: () => undefined,
  onStartRecipe: () => () => undefined,
  onUpdaterEvent: () => undefined,
  onMouseBackButtonClicked: () => undefined,
  offMouseBackButtonClicked: () => undefined,
  logInfo: (txt: unknown) => console.info('[electron.logInfo]', txt),
  openExternal: async (url: unknown) => {
    window.open(String(url), '_blank', 'noopener');
    return { ok: true };
  },
  listFiles: async () => [],
  listRecentDirs: async () => [],
  listGitWorktreeDirs: async () => [],
  listGitBranches: async () => [],
  getGitBranchInfo: async () => null,
  getAllowedExtensions: async () => null,
  getUpdateState: async () => null,
  getAutoDownloadDisabled: async () => true,
  isUsingGitHubFallback: async () => false,
  hasAcceptedRecipeBefore: async () => true,
  getIsFullScreen: async () => false,
  isAnyWindowFocused: async () => true,
  checkForOllama: async () => false,
};

// Anything not listed above becomes an async no-op so stray calls don't crash the UI.
const electron = new Proxy(explicit, {
  get(target, prop: string) {
    if (prop in target) return target[prop];
    const noop: AnyFn = async () => undefined;
    return noop;
  },
});

const w = window as unknown as Record<string, unknown>;
w.electron = electron;
w.appConfig = {
  get: (key: string) => previewConfig[key],
  getAll: () => previewConfig,
};
// Electron exposes `process.env` lookups in a few places via Vite defines; keep a stub.
w.process = w.process ?? { env: {} };
