import React, { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { CheckCircle2, Loader2, PlugZap, Power, Trash2 } from 'lucide-react';
import { useConfig } from '../ConfigContext';
import { acpReadConfig, acpUpsertConfig, hasConfiguredSecret } from '../../acp/config';
import { useStoredState } from '../../trading/storage';
import { useFeedPreferences } from '../../trading/market/useMarketFeed';
import {
  DEFAULT_MT5_FORM,
  MT5_SECRET_KEYS,
  buildMt5Extension,
  type Mt5ConnectionForm,
  type Mt5ConnectionMode,
} from '../../trading/market/mt5Connection';
import { MT5_READ_ONLY_TOOLS } from '../../trading/market/mt5Bridge';
import { isBrowserPreview } from '../../trading/branding';
import { errorMessage } from '../../utils/conversionUtils';
import { Field, GhostButton, GoldButton, Pill, inputClass } from './ui';
import { LabConnectionCard } from './LabConnectionCard';
import { cn } from '../../utils';

const MODES: Array<{ id: Mt5ConnectionMode; title: string; body: string }> = [
  {
    id: 'local',
    title: 'This Windows PC',
    body: 'Runs metatrader-mcp-server next to your MT5 terminal (needs Windows + MT5 + uv).',
  },
  {
    id: 'remote',
    title: 'Remote / VPS',
    body: 'Connect to an MT5 MCP server started with --transport streamable-http on a Windows machine or VPS.',
  },
  {
    id: 'custom',
    title: 'Other MT5 MCP',
    body: 'Any MCP server command (e.g. a read-only mt5-mcp, or your own).',
  },
];

export const Mt5ConnectionPanel: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const { extensionsList, addExtension, setExtensionEnabled, removeExtension } = useConfig();
  const [form, setForm] = useStoredState<Mt5ConnectionForm>('mt5Connection.v1', DEFAULT_MT5_FORM);
  const [prefs, setPrefs] = useFeedPreferences();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState('');
  const [stored, setStored] = useState({ login: false, password: false, server: false });
  const [busy, setBusy] = useState(false);

  const existing = extensionsList.find((e) => e.name === form.extensionName);
  const preview = isBrowserPreview();

  useEffect(() => {
    if (preview) return;
    void (async () => {
      try {
        const [l, p, s] = await Promise.all([
          acpReadConfig(MT5_SECRET_KEYS.login, true),
          acpReadConfig(MT5_SECRET_KEYS.password, true),
          acpReadConfig(MT5_SECRET_KEYS.server, true),
        ]);
        setStored({
          login: hasConfiguredSecret(l),
          password: hasConfiguredSecret(p),
          server: hasConfiguredSecret(s),
        });
      } catch {
        // backend not reachable yet
      }
    })();
  }, [preview]);

  const set = <K extends keyof Mt5ConnectionForm>(k: K, v: Mt5ConnectionForm[K]) =>
    setForm({ ...form, [k]: v });

  const needsSecrets = form.mode === 'local';
  const secretsReady =
    (login.trim() || stored.login) &&
    (password || stored.password) &&
    (server.trim() || stored.server);
  const canSave =
    !!form.extensionName.trim() &&
    (form.mode !== 'local' || secretsReady) &&
    (form.mode !== 'remote' || /^https?:\/\//.test(form.remoteUrl)) &&
    (form.mode !== 'custom' || form.customCommand.trim().length > 0);

  const save = async () => {
    if (preview) {
      toast.info('Preview mode: in the desktop app this saves the MT5 MCP server and secrets.');
      return;
    }
    setBusy(true);
    try {
      if (needsSecrets) {
        if (login.trim()) await acpUpsertConfig(MT5_SECRET_KEYS.login, login.trim(), true);
        if (password) await acpUpsertConfig(MT5_SECRET_KEYS.password, password, true);
        if (server.trim()) await acpUpsertConfig(MT5_SECRET_KEYS.server, server.trim(), true);
      }
      await addExtension(form.extensionName, buildMt5Extension(form), true);
      setPrefs({ ...prefs, mt5Extension: form.extensionName, preferMt5: true });
      setPassword('');
      setStored({
        login: stored.login || !!login.trim(),
        password: stored.password || !!password,
        server: stored.server || !!server.trim(),
      });
      toast.success('MetaTrader 5 MCP saved. The dashboard will switch to live MT5 data.');
      onDone?.();
    } catch (error) {
      toast.error(`Could not save MT5 connection: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 text-xs">
      <div className="flex items-center gap-2 rounded-xl bg-background-secondary px-3 py-2">
        <PlugZap className="w-4 h-4 text-gold-400" />
        <span className="text-text-primary font-medium">MCP extension “{form.extensionName}”</span>
        {existing ? (
          existing.enabled ? (
            <Pill tone="success" dot>
              Enabled
            </Pill>
          ) : (
            <Pill tone="warning">Disabled</Pill>
          )
        ) : (
          <Pill>Not configured</Pill>
        )}
        <div className="ml-auto flex gap-1">
          {existing && (
            <>
              <GhostButton
                onClick={() => void setExtensionEnabled(form.extensionName, !existing.enabled)}
              >
                <Power className="w-3.5 h-3.5" /> {existing.enabled ? 'Disable' : 'Enable'}
              </GhostButton>
              <GhostButton onClick={() => void removeExtension(form.extensionName)}>
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </GhostButton>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => set('mode', m.id)}
            className={cn(
              'text-left rounded-xl border px-3 py-2.5',
              form.mode === m.id
                ? 'border-gold-400/60 bg-gold-400/10'
                : 'border-border-secondary hover:bg-background-tertiary'
            )}
          >
            <div className="text-sm font-semibold text-text-primary">{m.title}</div>
            <div className="text-text-secondary mt-0.5">{m.body}</div>
          </button>
        ))}
      </div>

      {form.mode === 'local' && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field
              label="MT5 login"
              hint={stored.login ? 'Saved in keychain — leave empty to keep' : undefined}
            >
              <input
                className={inputClass}
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="e.g. 51234567"
              />
            </Field>
            <Field
              label="Password"
              hint={
                stored.password
                  ? 'Saved in keychain — leave empty to keep'
                  : 'Stored as a secret, never in config.yaml'
              }
            >
              <input
                type="password"
                className={inputClass}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </Field>
            <Field
              label="Broker server"
              hint={stored.server ? 'Saved in keychain — leave empty to keep' : undefined}
            >
              <input
                className={inputClass}
                value={server}
                onChange={(e) => setServer(e.target.value)}
                placeholder="e.g. MetaQuotes-Demo"
              />
            </Field>
            <Field label="terminal64.exe path (optional)" className="md:col-span-2">
              <input
                className={inputClass}
                value={form.terminalPath}
                onChange={(e) => set('terminalPath', e.target.value)}
                placeholder="C:\Program Files\MetaTrader 5\terminal64.exe"
              />
            </Field>
            <Field label="Package version (optional)">
              <input
                className={inputClass}
                value={form.packageVersion}
                onChange={(e) => set('packageVersion', e.target.value)}
                placeholder="latest (e.g. 0.5.1)"
              />
            </Field>
          </div>
          <ul className="list-disc pl-5 text-text-tertiary space-y-0.5">
            <li>
              Install MetaTrader 5, log in once and enable{' '}
              <b>Tools → Options → Expert Advisors → Allow algorithmic trading</b>.
            </li>
            <li>
              Uses <code>metatrader-mcp-server</code> (MIT, PyPI) through <code>uv</code>; the
              MetaTrader5 Python package only runs on Windows.
            </li>
            <li>
              Start with a <b>demo</b> account. Analysis agents only get the read tools (
              {MT5_READ_ONLY_TOOLS.length}).
            </li>
          </ul>
        </>
      )}

      {form.mode === 'remote' && (
        <div className="flex flex-col gap-3">
          <Field
            label="Server URL"
            hint="On the Windows machine: metatrader-mcp-server --login … --password … --server … --transport streamable-http --port 8080"
          >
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
        <Field
          label="Command"
          hint="Credentials should be provided via the server's own config or env vars (set them in MCP Servers)."
        >
          <input
            className={`${inputClass} font-mono`}
            value={form.customCommand}
            onChange={(e) => set('customCommand', e.target.value)}
          />
        </Field>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Field label="Extension name">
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
            value={form.timeout}
            onChange={(e) => set('timeout', Number(e.target.value))}
          />
        </Field>
        <label className="col-span-2 flex items-center gap-2 self-end pb-2 text-text-primary">
          <input
            type="checkbox"
            checked={prefs.preferMt5}
            onChange={(e) => setPrefs({ ...prefs, preferMt5: e.target.checked })}
          />
          Use MT5 data on the dashboard when available (otherwise simulation)
        </label>
      </div>

      <div className="flex justify-end gap-2">
        {existing && !busy && (
          <span className="mr-auto inline-flex items-center gap-1 text-text-success">
            <CheckCircle2 className="w-3.5 h-3.5" /> Saved — agents with “MT5” attached will use it.
          </span>
        )}
        <GoldButton onClick={() => void save()} disabled={!canSave || busy}>
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {existing ? 'Update connection' : 'Connect MetaTrader 5'}
        </GoldButton>
      </div>

      <LabConnectionCard />
    </div>
  );
};
