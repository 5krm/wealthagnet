/**
 * Environment setup for the bundled WealthAgent core engine.
 *
 *  - Users configure the app with WEALTHAGENT_* variables; they are mapped onto the variable
 *    names the core engine reads.
 *  - The engine's config/data live inside the app's own data folder
 *    (e.g. %APPDATA%\WealthAgent\core) instead of a shared location.
 *  - Settings from 1.x installs are copied over once.
 */
import fs from 'node:fs';
import path from 'node:path';

const ENGINE_PREFIX = 'GOOSE_'; // internal engine variable prefix (not user-facing)
const BRAND_PREFIX = 'WEALTHAGENT_';
/** Brand variables that belong to the desktop app itself and must not be forwarded. */
const DESKTOP_ONLY = new Set(['WEALTHAGENT_PREVIEW', 'WEALTHAGENT_LLAMA_SERVER']);
const MAX_MIGRATED_FILE = 512 * 1024 * 1024;
const MIGRATION_MARKER = '.migrated-from-1x';

export type Env = Record<string, string | undefined>;
export type Platform = typeof process.platform;

export function engineVar(name: string): string {
  return `${ENGINE_PREFIX}${name}`;
}

/** WEALTHAGENT_FOO=1 → engine FOO=1 (only when the engine variable is not already set). */
export function applyBrandEnvAliases(env: Env): string[] {
  const mapped: string[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith(BRAND_PREFIX) || DESKTOP_ONLY.has(key) || value === undefined) continue;
    const target = engineVar(key.slice(BRAND_PREFIX.length));
    if (env[target] === undefined) {
      env[target] = value;
      mapped.push(target);
    }
  }
  return mapped;
}

export interface LegacyDirs {
  config: string;
  data: string;
  state?: string;
}

/** Where 1.x builds stored engine settings (matches the engine's previous defaults). */
export function legacyDirs(platform: Platform, home: string, env: Env): LegacyDirs | null {
  const legacyName = 'goose'; // 1.x engine folder name
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const base = path.join(appData, 'Block', legacyName);
    return { config: path.join(base, 'config'), data: path.join(base, 'data') };
  }
  if (platform === 'linux') {
    return {
      config: path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), legacyName),
      data: path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), legacyName),
      state: path.join(env.XDG_STATE_HOME || path.join(home, '.local', 'state'), legacyName),
    };
  }
  if (platform === 'darwin') {
    const base = path.join(home, 'Library', 'Application Support', `Block.${legacyName}`);
    return { config: path.join(base, 'config'), data: path.join(base, 'data') };
  }
  return null;
}

function copyTree(src: string, dst: string): number {
  let copied = 0;
  if (!fs.existsSync(src)) return 0;
  fs.cpSync(src, dst, {
    recursive: true,
    errorOnExist: false,
    force: false,
    filter: (p) => {
      try {
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) return false;
        if (st.isFile()) {
          if (st.size > MAX_MIGRATED_FILE) return false; // skip downloaded models etc.
          copied++;
        }
        return true;
      } catch {
        return false;
      }
    },
  });
  return copied;
}

/** Copies 1.x settings into the new core folder once. Returns the number of files copied. */
export function migrateLegacyData(coreRoot: string, legacy: LegacyDirs | null): number {
  const marker = path.join(coreRoot, MIGRATION_MARKER);
  if (fs.existsSync(marker) || !legacy) return 0;
  // fresh core folder only: never overwrite settings made with 2.x
  if (fs.existsSync(path.join(coreRoot, 'config', 'config.yaml'))) {
    fs.mkdirSync(coreRoot, { recursive: true });
    fs.writeFileSync(marker, new Date().toISOString());
    return 0;
  }
  let copied = 0;
  try {
    copied += copyTree(legacy.config, path.join(coreRoot, 'config'));
    copied += copyTree(legacy.data, path.join(coreRoot, 'data'));
    if (legacy.state) copied += copyTree(legacy.state, path.join(coreRoot, 'state'));
  } catch (e) {
    console.warn('[core] migration of 1.x settings failed:', e);
  }
  fs.mkdirSync(coreRoot, { recursive: true });
  fs.writeFileSync(marker, new Date().toISOString());
  return copied;
}

/**
 * Prepares process.env before anything reads it. Points the engine at <userData>/core unless the
 * user chose a root explicitly.
 */
export function prepareCoreEnvironment(opts: {
  env: Env;
  userDataDir: string;
  home: string;
  platform: Platform;
}): { coreRoot: string; migratedFiles: number; aliases: string[] } {
  const aliases = applyBrandEnvAliases(opts.env);
  const rootVar = engineVar('PATH_ROOT');
  const explicit = opts.env[rootVar];
  if (explicit && path.isAbsolute(explicit)) {
    return { coreRoot: explicit, migratedFiles: 0, aliases };
  }
  const coreRoot = path.join(opts.userDataDir, 'core');
  opts.env[rootVar] = coreRoot;
  let migratedFiles = 0;
  try {
    migratedFiles = migrateLegacyData(coreRoot, legacyDirs(opts.platform, opts.home, opts.env));
  } catch (e) {
    console.warn('[core] could not prepare data folder:', e);
  }
  return { coreRoot, migratedFiles, aliases };
}
