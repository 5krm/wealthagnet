import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { FlaskConical, Loader2, Power, Trash2 } from 'lucide-react';
import { useConfig } from '../ConfigContext';
import { useStoredState } from '../../trading/storage';
import {
  DEFAULT_LAB_FORM,
  LAB_EXTENSION_NAME,
  buildLabExtension,
  isLocalPath,
  type LabConnectionForm,
} from '../../trading/market/labConnection';
import { isBrowserPreview } from '../../trading/branding';
import { errorMessage } from '../../utils/conversionUtils';
import { Field, GhostButton, GoldButton, Pill, inputClass } from './ui';

/** Installs the WealthLab MCP server (trained playbook, backtests, sizing and guard maths). */
export const LabConnectionCard: React.FC = () => {
  const { extensionsList, addExtension, setExtensionEnabled, removeExtension } = useConfig();
  const [form, setForm] = useStoredState<LabConnectionForm>('labConnection.v1', DEFAULT_LAB_FORM);
  const [busy, setBusy] = useState(false);
  const existing = extensionsList.find((e) => e.name === LAB_EXTENSION_NAME);
  const set = <K extends keyof LabConnectionForm>(k: K, v: LabConnectionForm[K]) =>
    setForm({ ...form, [k]: v });

  const save = async () => {
    if (isBrowserPreview()) {
      toast.info('Preview mode: in the desktop app this installs the WealthLab MCP server.');
      return;
    }
    setBusy(true);
    try {
      await addExtension(LAB_EXTENSION_NAME, buildLabExtension(form), true);
      toast.success(
        'WealthLab installed. Agents with “Lab” attached can now scan the trained playbook.'
      );
    } catch (error) {
      toast.error(`Could not install WealthLab: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border-secondary p-3 text-xs">
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-gold-400" />
        <span className="text-sm font-semibold text-text-primary">
          WealthLab — trained playbook
        </span>
        {existing ? (
          existing.enabled ? (
            <Pill tone="success" dot>
              Enabled
            </Pill>
          ) : (
            <Pill tone="warning">Disabled</Pill>
          )
        ) : (
          <Pill>Not installed</Pill>
        )}
        <div className="ml-auto flex gap-1">
          {existing && (
            <>
              <GhostButton
                onClick={() => void setExtensionEnabled(LAB_EXTENSION_NAME, !existing.enabled)}
              >
                <Power className="w-3.5 h-3.5" /> {existing.enabled ? 'Disable' : 'Enable'}
              </GhostButton>
              <GhostButton onClick={() => void removeExtension(LAB_EXTENSION_NAME)}>
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </GhostButton>
            </>
          )}
        </div>
      </div>
      <p className="text-text-secondary">
        Gives agents the walk-forward-validated gold strategies (scan_gold_setups), backtests,
        broker-exact position sizing and Akram guard decisions. It has no order tools. It uses the
        same MT5 login stored above for live scans.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Field
          label="Source"
          className="md:col-span-2"
          hint={
            isLocalPath(form.source)
              ? 'Local folder → uv run --directory <folder> wealthlab mcp'
              : 'Package / git source → uvx --from <source> wealthlab mcp (git required)'
          }
        >
          <input
            className={`${inputClass} font-mono`}
            value={form.source}
            onChange={(e) => set('source', e.target.value)}
          />
        </Field>
        <Field label="terminal64.exe path (optional)">
          <input
            className={inputClass}
            value={form.terminalPath}
            onChange={(e) => set('terminalPath', e.target.value)}
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <GoldButton onClick={() => void save()} disabled={busy || !form.source.trim()}>
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {existing ? 'Update WealthLab' : 'Install WealthLab'}
        </GoldButton>
      </div>
    </div>
  );
};
