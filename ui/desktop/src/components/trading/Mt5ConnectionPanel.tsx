import React, { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  CheckCircle2,
  FolderOpen,
  Loader2,
  PlugZap,
  Power,
  RefreshCw,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import { useConfig } from '../ConfigContext';
import { acpReadConfig, acpUpsertConfig, hasConfiguredSecret } from '../../acp/config';
import { buildMt5Extension, MT5_SECRET_KEYS } from '../../trading/market/mt5Connection';
import { getMt5Api } from '../../trading/market/mt5Bridge';
import { refreshMt5Link, setMt5LinkState, useMt5Link } from '../../trading/market/useMt5Link';
import { buildLaunch, serverEnv, settingsProblem } from '../../mt5/launch';
import type {
  Mt5DiagnosticReport,
  Mt5LinkMode,
  Mt5LinkSettings,
  Mt5ServerTradeMode,
} from '../../mt5/types';
import { errorMessage } from '../../utils/conversionUtils';
import { Field, GhostButton, GoldButton, Pill, inputClass } from './ui';
import { LabConnectionCard } from './LabConnectionCard';
import { cn } from '../../utils';

const MODES: Array<{ id: Mt5LinkMode; title: string; body: string }> = [
  {
    id: 'local',
    title: 'Local MCP (uv)',
    body: 'metatrader5-local-mcp on this Windows PC: uv --directory <project> run --locked mt5-mcp',
  },
  {
    id: 'remote',
    title: 'Remote / VPS',
    body: 'An MT5 MCP server reachable over streamable HTTP on a Windows machine or VPS.',
  },
  {
    id: 'custom',
    title: 'Custom command',
    body: 'Any other command that starts an MT5 MCP server over stdio.',
  },
];

const TRADE_MODES: Array<{ id: Mt5ServerTradeMode | ''; label: string }> = [
  { id: '', label: 'Server default (.env, else demo)' },
  { id: 'demo', label: 'demo — demo accounts only' },
  { id: 'read_only', label: 'read_only — no orders at all' },
  { id: 'contest', label: 'contest — contest accounts' },
  { id: 'live', label: 'live — real money' },
];

export const PHASE_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  ready: 'success',
  starting: 'warning',
  initializing: 'warning',
  error: 'danger',
  stopped: 'neutral',
  idle: 'neutral',
};

export const Mt5ConnectionPanel: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const { addExtension } = useConfig();
  const { available, state, status } = useMt5Link();
  const [form, setForm] = useState<Mt5LinkSettings | null>(state?.settings ?? null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'save' | 'diagnose' | 'disconnect' | null>(null);
  const [report, setReport] = useState<Mt5DiagnosticReport | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const api = getMt5Api();

  useEffect(() => {
    if (!form && state) setForm(state.settings);
  }, [state, form]);

  useEffect(() => {
    void refreshMt5Link();
  }, []);

  useEffect(() => {
    if (!showLogs || !api) return;
    let alive = true;
    const load = () => api.getLogs().then((l) => alive && setLogs(l));
    void load();
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [showLogs, api]);

  if (!available || !api) {
    return (
      <div className="flex flex-col gap-3 text-xs text-text-secondary">
        <p>
          The MetaTrader 5 link runs in the WealthAgent desktop app (Windows, with MetaTrader 5 and
          uv installed). It is not available in the browser preview.
        </p>
        <LabConnectionCard />
      </div>
    );
  }
  if (!form) {
    return (
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading MT5 link…
      </div>
    );
  }

  const set = <K extends keyof Mt5LinkSettings>(k: K, v: Mt5LinkSettings[K]) =>
    setForm({ ...form, [k]: v });
  const problem = settingsProblem(form);
  const preview = buildLaunch(form, null, {}, form.uvPath.trim() || state?.uvCommand || 'uv');
  const envPreview = serverEnv(form);

  const browse = async (kind: 'project' | 'uv' | 'terminal' | 'env') => {
    const picked = kind === 'project' ? await api.chooseProjectDir() : await api.chooseFile(kind);
    if (!picked) return;
    if (kind === 'project') set('projectDir', picked);
    if (kind === 'uv') set('uvPath', picked);
    if (kind === 'terminal') set('terminalPath', picked);
    if (kind === 'env') set('envFile', picked);
  };

  /** Registers the same server for agents (core config + keychain secrets). */
  const syncAgents = async (saved: Mt5LinkSettings) => {
    const env = serverEnv(saved);
    for (const [key, value] of Object.entries(env)) await acpUpsertConfig(key, value, true);
    if (password) await acpUpsertConfig(MT5_SECRET_KEYS.password, password, true);
    let hasPassword = !!password;
    if (!hasPassword) {
      try {
        hasPassword = hasConfiguredSecret(await acpReadConfig(MT5_SECRET_KEYS.password, true));
      } catch {
        hasPassword = false;
      }
    }
    await addExtension(
      saved.extensionName,
      buildMt5Extension(saved, { hasPassword, uvCommand: state?.uvCommand }),
      true
    );
  };

  const saveAndConnect = async () => {
    setBusy('save');
    setReport(null);
    try {
      const next = await api.saveSettings(form, password ? password : undefined);
      setMt5LinkState(next);
      try {
        await syncAgents(next.settings);
      } catch (error) {
        toast.warn(`Dashboard link saved, but agents could not be updated: ${errorMessage(error)}`);
      }
      setPassword('');
      const connected = await api.connect();
      setMt5LinkState(connected);
      if (connected.status.phase === 'ready') {
        toast.success(`MetaTrader 5 connected — ${connected.status.toolCount} tools`);
        onDone?.();
      } else {
        toast.error(connected.status.error ?? 'MetaTrader 5 link failed');
      }
    } catch (error) {
      toast.error(`Could not save the MT5 connection: ${errorMessage(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const diagnose = async () => {
    setBusy('diagnose');
    try {
      const next = await api.saveSettings(form, password ? password : undefined);
      setMt5LinkState(next);
      setReport(await api.diagnose());
      void refreshMt5Link();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    try {
      setMt5LinkState(await api.disconnect());
    } finally {
      setBusy(null);
    }
  };

  const phase = status?.phase ?? 'idle';

  return (
    <div className="flex flex-col gap-4 text-xs">
      {/* Link status */}
      <div className="flex flex-col gap-2 rounded-xl bg-background-secondary px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <PlugZap className="h-4 w-4 text-gold-400" />
          <span className="font-medium text-text-primary">MetaTrader 5 link</span>
          <Pill tone={PHASE_TONE[phase]} dot pulse={phase === 'ready'}>
            {phase}
          </Pill>
          {status?.serverName && (
            <span className="text-text-tertiary">
              {status.serverName} {status.serverVersion} · {status.toolCount} tools
            </span>
          )}
          <div className="ml-auto flex gap-1">
            <GhostButton onClick={() => void diagnose()} disabled={busy !== null}>
              {busy === 'diagnose' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Stethoscope className="h-3.5 w-3.5" />
              )}
              Test connection
            </GhostButton>
            {phase === 'ready' ? (
              <GhostButton onClick={() => void disconnect()} disabled={busy !== null}>
                <Power className="h-3.5 w-3.5" /> Disconnect
              </GhostButton>
            ) : (
              <GhostButton
                onClick={() => void api.connect().then(setMt5LinkState)}
                disabled={busy !== null || !!problem}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reconnect
              </GhostButton>
            )}
          </div>
        </div>
        {status?.error && (
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-border-danger/30 bg-background-danger/10 p-2 font-mono text-[11px] text-text-danger">
            {status.error}
          </pre>
        )}
      </div>

      {report && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-border-secondary p-3">
          <div className="mb-1 font-semibold text-text-primary">
            Connection test {report.ok ? '— all good' : '— failed'}
          </div>
          {report.steps.map((s) => (
            <div key={s.id} className="flex items-start gap-2">
              {s.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-success" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-danger" />
              )}
              <span className="w-36 shrink-0 font-medium text-text-primary">{s.label}</span>
              <span className="whitespace-pre-wrap break-all font-mono text-[11px] text-text-secondary">
                {s.detail}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Mode */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => set('mode', m.id)}
            className={cn(
              'rounded-xl border px-3 py-2.5 text-left',
              form.mode === m.id
                ? 'border-gold-400/60 bg-gold-400/10'
                : 'border-border-secondary hover:bg-background-tertiary'
            )}
          >
            <div className="text-sm font-semibold text-text-primary">{m.title}</div>
            <div className="mt-0.5 text-text-secondary">{m.body}</div>
          </button>
        ))}
      </div>

      {form.mode === 'local' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <Field
            label="Project folder (contains pyproject.toml)"
            className="md:col-span-4"
            hint="e.g. C:\Users\you\Documents\MCP for M5T"
          >
            <div className="flex gap-1">
              <input
                className={inputClass}
                value={form.projectDir}
                onChange={(e) => set('projectDir', e.target.value)}
                placeholder="C:\Users\you\Documents\MCP for M5T"
              />
              <GhostButton onClick={() => void browse('project')}>
                <FolderOpen className="h-3.5 w-3.5" />
              </GhostButton>
            </div>
          </Field>
          <Field label="Script" className="md:col-span-1">
            <input
              className={inputClass}
              value={form.script}
              onChange={(e) => set('script', e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-text-primary md:col-span-1">
            <input
              type="checkbox"
              checked={form.locked}
              onChange={(e) => set('locked', e.target.checked)}
            />
            --locked
          </label>
          <Field
            label="uv executable (optional)"
            className="md:col-span-6"
            hint={`Will use: ${state?.uvCommand || 'uv'}`}
          >
            <div className="flex gap-1">
              <input
                className={inputClass}
                value={form.uvPath}
                onChange={(e) => set('uvPath', e.target.value)}
                placeholder="Found automatically (PATH, %USERPROFILE%\.local\bin, WinGet…)"
              />
              <GhostButton onClick={() => void browse('uv')}>
                <FolderOpen className="h-3.5 w-3.5" />
              </GhostButton>
            </div>
          </Field>
        </div>
      )}

      {form.mode === 'remote' && (
        <div className="flex flex-col gap-2">
          <Field label="Server URL" hint="streamable-http endpoint, e.g. http://10.0.0.5:8000/mcp">
            <input
              className={inputClass}
              value={form.remoteUrl}
              onChange={(e) => set('remoteUrl', e.target.value)}
            />
          </Field>
          <p className="text-text-warning">
            Only expose the server on a private network or through a VPN/SSH tunnel — anyone who can
            reach it can trade the account.
          </p>
        </div>
      )}

      {form.mode === 'custom' && (
        <Field label="Command" hint="Started over stdio with the environment variables below.">
          <input
            className={`${inputClass} font-mono`}
            value={form.customCommand}
            onChange={(e) => set('customCommand', e.target.value)}
            placeholder="uv --directory C:\path\to\server run mt5-mcp"
          />
        </Field>
      )}

      {/* Server environment */}
      {form.mode !== 'remote' && (
        <div className="flex flex-col gap-3 rounded-xl border border-border-secondary p-3">
          <div className="font-semibold text-text-primary">Account & server environment</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Field label="MT5_TRADE_MODE">
              <select
                className={inputClass}
                value={form.tradeMode}
                onChange={(e) => set('tradeMode', e.target.value as Mt5ServerTradeMode | '')}
              >
                {TRADE_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-text-primary md:col-span-2">
              <input
                type="checkbox"
                checked={form.useActiveAccount}
                onChange={(e) => set('useActiveAccount', e.target.checked)}
              />
              MT5_USE_ACTIVE_ACCOUNT — use the account already logged in to the terminal (no
              password; checked against login/server)
            </label>
            <Field label="MT5_LOGIN" hint="Empty = from the server's .env">
              <input
                className={inputClass}
                value={form.login}
                onChange={(e) => set('login', e.target.value)}
                placeholder="e.g. 6425457"
              />
            </Field>
            <Field
              label="MT5_PASSWORD"
              hint={
                form.useActiveAccount
                  ? 'Not needed with the active account'
                  : status?.hasPassword
                    ? 'Saved (encrypted) — leave empty to keep'
                    : state?.canEncrypt
                      ? 'Encrypted with the OS keychain; empty = from .env'
                      : 'OS encryption unavailable — use the .env file instead'
              }
            >
              <input
                type="password"
                className={inputClass}
                value={password}
                disabled={form.useActiveAccount || !state?.canEncrypt}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </Field>
            <Field label="MT5_SERVER" hint="Empty = from the server's .env">
              <input
                className={inputClass}
                value={form.server}
                onChange={(e) => set('server', e.target.value)}
                placeholder="e.g. Headway-Demo"
              />
            </Field>
            <Field label="MT5_TERMINAL_PATH (optional)" className="md:col-span-2">
              <div className="flex gap-1">
                <input
                  className={inputClass}
                  value={form.terminalPath}
                  onChange={(e) => set('terminalPath', e.target.value)}
                  placeholder="C:\Program Files\MetaTrader 5\terminal64.exe"
                />
                <GhostButton onClick={() => void browse('terminal')}>
                  <FolderOpen className="h-3.5 w-3.5" />
                </GhostButton>
              </div>
            </Field>
            <Field label="MT5_TIMEOUT_MS (optional)">
              <input
                className={inputClass}
                value={form.terminalTimeoutMs}
                onChange={(e) => set('terminalTimeoutMs', e.target.value.replace(/[^\d]/g, ''))}
                placeholder="60000"
              />
            </Field>
            <Field label="MT5_MARKET_TIME_OFFSET_MINUTES" hint="e.g. 120 for a UTC+2 broker">
              <input
                className={inputClass}
                value={form.marketTimeOffsetMinutes}
                onChange={(e) =>
                  set('marketTimeOffsetMinutes', e.target.value.replace(/[^\d-]/g, ''))
                }
                placeholder="120"
              />
            </Field>
            <Field label="MT5_ENV_FILE (optional)" className="md:col-span-2">
              <div className="flex gap-1">
                <input
                  className={inputClass}
                  value={form.envFile}
                  onChange={(e) => set('envFile', e.target.value)}
                  placeholder="C:\path\to\custom.env"
                />
                <GhostButton onClick={() => void browse('env')}>
                  <FolderOpen className="h-3.5 w-3.5" />
                </GhostButton>
              </div>
            </Field>
          </div>
          {form.tradeMode === 'live' && (
            <p className="rounded-lg border border-border-danger/40 bg-background-danger/10 px-2 py-1.5 text-text-danger">
              Live mode lets the server send real-money orders. Every order from WealthAgent still
              needs your confirmation, but keep risk small.
            </p>
          )}
        </div>
      )}

      {/* Advanced */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Agent extension name">
          <input
            className={inputClass}
            value={form.extensionName}
            onChange={(e) => set('extensionName', e.target.value.trim())}
          />
        </Field>
        <Field label="Timeout (s)">
          <input
            type="number"
            min="10"
            className={inputClass}
            value={form.timeoutSec}
            onChange={(e) => set('timeoutSec', Number(e.target.value))}
          />
        </Field>
        <label className="col-span-2 flex items-center gap-2 self-end pb-2 text-text-primary">
          <input
            type="checkbox"
            checked={form.autoConnect}
            onChange={(e) => set('autoConnect', e.target.checked)}
          />
          Connect automatically when WealthAgent starts
        </label>
      </div>

      <div className="rounded-lg bg-background-secondary p-2 font-mono text-[11px] text-text-secondary break-all">
        {form.mode === 'remote' ? form.remoteUrl : preview.commandLine}
        {form.mode !== 'remote' && Object.keys(envPreview).length > 0 && (
          <div className="mt-1 text-text-tertiary">
            {Object.entries(envPreview)
              .map(([k, v]) => `${k}=${v}`)
              .join('  ')}
            {password || status?.hasPassword ? '  MT5_PASSWORD=••••' : ''}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          className="mr-auto text-text-tertiary hover:text-text-primary"
          onClick={() => setShowLogs((v) => !v)}
        >
          {showLogs ? 'Hide server log' : 'Show server log'}
        </button>
        {problem && <span className="text-text-warning">{problem}</span>}
        <GoldButton onClick={() => void saveAndConnect()} disabled={!!problem || busy !== null}>
          {busy === 'save' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save & connect
        </GoldButton>
      </div>

      {showLogs && (
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-background-secondary p-2 font-mono text-[11px] text-text-secondary">
          {logs.length ? logs.join('\n') : 'No output yet.'}
        </pre>
      )}

      <LabConnectionCard />
    </div>
  );
};
