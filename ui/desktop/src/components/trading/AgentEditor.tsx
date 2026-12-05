import React, { useEffect, useState } from 'react';
import { useConfig } from '../ConfigContext';
import type { ProviderDetails } from '../../types/providers';
import type { AgentAccess, AgentIcon, TradingAgent } from '../../trading/agents/types';
import { Modal } from './Modal';
import { AGENT_ICONS, Field, GhostButton, GoldButton, inputClass } from './ui';
import { cn } from '../../utils';

export const TRADING_SKILLS: Array<{ name: string; label: string }> = [
  { name: 'akram-law', label: "Akram's law (exits)" },
  { name: 'risk-position-sizing', label: 'Risk & position sizing' },
  { name: 'news-calendar-protocol', label: 'News calendar protocol' },
  { name: 'market-regime-analysis', label: 'Market regime analysis' },
  { name: 'gold-validated-playbook', label: 'Validated gold playbook (trained)' },
  { name: 'gold-strategy-cards', label: 'Gold strategy cards' },
  { name: 'mt5-execution-safety', label: 'MT5 execution safety' },
  { name: 'trading-journal-reporting', label: 'Journal & reporting' },
];

const COLORS = [
  '#f5c451',
  '#60a5fa',
  '#f87171',
  '#34d399',
  '#c084fc',
  '#fb923c',
  '#22d3ee',
  '#94a3b8',
];
const textarea = `${inputClass} font-mono text-xs leading-relaxed resize-y`;

export const AgentEditor: React.FC<{
  agent: TradingAgent | null;
  onClose: () => void;
  onSave: (a: TradingAgent) => void;
  onReset?: (id: string) => void;
}> = ({ agent, onClose, onSave, onReset }) => {
  const { extensionsList, getProviders } = useConfig();
  const [draft, setDraft] = useState<TradingAgent | null>(agent);
  const [providers, setProviders] = useState<ProviderDetails[]>([]);
  const [tab, setTab] = useState<'profile' | 'brain' | 'tools'>('profile');

  useEffect(() => {
    setDraft(agent);
    setTab('profile');
  }, [agent]);
  useEffect(() => {
    if (!agent) return;
    getProviders(false)
      .then((list) => setProviders(list.filter((p) => p.is_configured)))
      .catch(() => setProviders([]));
  }, [agent, getProviders]);

  if (!draft) return null;
  const set = <K extends keyof TradingAgent>(k: K, v: TradingAgent[K]) =>
    setDraft({ ...draft, [k]: v });
  const toggleSkill = (name: string) =>
    set(
      'skills',
      draft.skills.includes(name) ? draft.skills.filter((s) => s !== name) : [...draft.skills, name]
    );
  const toggleExt = (name: string) =>
    set(
      'extraExtensions',
      draft.extraExtensions.includes(name)
        ? draft.extraExtensions.filter((s) => s !== name)
        : [...draft.extraExtensions, name]
    );
  const provider = providers.find((p) => p.name === draft.provider);
  const mcpExtensions = extensionsList.filter(
    (e) => e.type === 'stdio' || e.type === 'streamable_http'
  );

  return (
    <Modal
      open={!!agent}
      onClose={onClose}
      width="xl"
      title={draft.builtin ? `Edit ${draft.name}` : draft.name || 'New agent'}
      subtitle="Agents become WealthAgent recipes: instructions + your mandate + the tools you attach here."
      footer={
        <>
          {draft.builtin && onReset && (
            <GhostButton
              onClick={() => {
                onReset(draft.id);
                onClose();
              }}
            >
              Restore default
            </GhostButton>
          )}
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <GoldButton
            disabled={!draft.name.trim() || !draft.instructions.trim()}
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Save agent
          </GoldButton>
        </>
      }
    >
      <div className="flex gap-1 mb-4">
        {(
          [
            ['profile', 'Profile'],
            ['brain', 'Instructions & model'],
            ['tools', 'Skills & MCP tools'],
          ] as const
        ).map(([id, label]) => (
          <GhostButton key={id} active={tab === id} onClick={() => setTab(id)}>
            {label}
          </GhostButton>
        ))}
      </div>

      {tab === 'profile' && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name">
              <input
                className={inputClass}
                value={draft.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </Field>
            <Field label="Arabic name">
              <input
                dir="rtl"
                className={inputClass}
                value={draft.nameAr}
                onChange={(e) => set('nameAr', e.target.value)}
              />
            </Field>
            <Field label="Role">
              <input
                className={inputClass}
                value={draft.role}
                onChange={(e) => set('role', e.target.value)}
              />
            </Field>
            <Field label="Access" hint="Analysis agents never get order tools, even in live mode.">
              <select
                className={inputClass}
                value={draft.access}
                onChange={(e) => set('access', e.target.value as AgentAccess)}
              >
                <option value="read">Analysis only (read)</option>
                <option value="execute">Can execute in LIVE mode</option>
              </select>
            </Field>
          </div>
          <Field label="Description">
            <textarea
              className={`${inputClass} min-h-[60px]`}
              value={draft.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Icon">
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(AGENT_ICONS) as AgentIcon[]).map((k) => {
                  const Icon = AGENT_ICONS[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => set('icon', k)}
                      className={cn(
                        'rounded-lg border p-1.5',
                        draft.icon === k
                          ? 'border-gold-400 bg-gold-400/10'
                          : 'border-border-secondary hover:bg-background-tertiary'
                      )}
                    >
                      <Icon className="w-4 h-4" style={{ color: draft.color }} />
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="Colour">
              <div className="flex flex-wrap gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => set('color', c)}
                    className={cn(
                      'h-7 w-7 rounded-full border-2',
                      draft.color === c ? 'border-text-primary' : 'border-transparent'
                    )}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </Field>
          </div>
          <Field label="Starter prompt (sent when you launch the agent)">
            <textarea
              dir="auto"
              className={`${inputClass} min-h-[60px]`}
              value={draft.starterPrompt}
              onChange={(e) => set('starterPrompt', e.target.value)}
            />
          </Field>
          <Field label="Quick prompts (one per line)">
            <textarea
              dir="auto"
              className={`${inputClass} min-h-[60px]`}
              value={draft.quickPrompts.join('\n')}
              onChange={(e) =>
                set(
                  'quickPrompts',
                  e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean)
                )
              }
            />
          </Field>
        </div>
      )}

      {tab === 'brain' && (
        <div className="flex flex-col gap-3">
          <Field
            label="System instructions"
            hint="Your mandate, access rules and skill list are appended automatically at launch."
          >
            <textarea
              dir="auto"
              className={`${textarea} min-h-[280px]`}
              value={draft.instructions}
              onChange={(e) => set('instructions', e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Field label="Provider" hint="Empty = app default (local or cloud)">
              <select
                className={inputClass}
                value={draft.provider ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, provider: e.target.value || undefined, model: undefined })
                }
              >
                <option value="">Use default</option>
                {providers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.metadata.display_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Model">
              <input
                className={inputClass}
                list="wa-agent-models"
                value={draft.model ?? ''}
                disabled={!draft.provider}
                placeholder={provider?.metadata.default_model ?? 'default'}
                onChange={(e) => set('model', e.target.value || undefined)}
              />
              <datalist id="wa-agent-models">
                {provider?.metadata.known_models.map((m) => (
                  <option key={m.name} value={m.name} />
                ))}
              </datalist>
            </Field>
            <Field label="Temperature">
              <input
                type="number"
                step="0.1"
                min="0"
                max="2"
                className={inputClass}
                value={draft.temperature ?? ''}
                onChange={(e) =>
                  set('temperature', e.target.value === '' ? undefined : Number(e.target.value))
                }
              />
            </Field>
            <Field label="Max turns">
              <input
                type="number"
                min="1"
                className={inputClass}
                value={draft.maxTurns ?? ''}
                onChange={(e) =>
                  set('maxTurns', e.target.value === '' ? undefined : Number(e.target.value))
                }
              />
            </Field>
          </div>
        </div>
      )}

      {tab === 'tools' && (
        <div className="flex flex-col gap-4">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-text-tertiary mb-2">
              Built-in trading skills
            </h4>
            <div className="grid grid-cols-2 gap-1.5">
              {TRADING_SKILLS.map((s) => (
                <label
                  key={s.name}
                  className="flex items-center gap-2 rounded-lg border border-border-secondary px-2.5 py-1.5 text-xs text-text-primary"
                >
                  <input
                    type="checkbox"
                    checked={draft.skills.includes(s.name)}
                    onChange={() => toggleSkill(s.name)}
                  />
                  {s.label}
                  <span className="ml-auto font-mono text-[10px] text-text-tertiary">{s.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-text-tertiary mb-2">
              Core tools
            </h4>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex items-center gap-2 rounded-lg border border-border-secondary px-2.5 py-1.5 text-xs text-text-primary">
                <input
                  type="checkbox"
                  checked={draft.useMt5}
                  onChange={(e) => set('useMt5', e.target.checked)}
                />
                MetaTrader 5 MCP (account, prices, orders)
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-border-secondary px-2.5 py-1.5 text-xs text-text-primary">
                <input
                  type="checkbox"
                  checked={draft.useMemory}
                  onChange={(e) => set('useMemory', e.target.checked)}
                />
                Memory (remembers mandate &amp; lessons)
              </label>
              <label className="col-span-2 flex items-center gap-2 rounded-lg border border-border-secondary px-2.5 py-1.5 text-xs text-text-primary">
                <input
                  type="checkbox"
                  checked={!!draft.useLab}
                  onChange={(e) => set('useLab', e.target.checked)}
                />
                WealthLab (validated playbook scans, backtests, sizing &amp; Akram guard maths)
              </label>
            </div>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-text-tertiary mb-2">
              Additional MCP servers
            </h4>
            {mcpExtensions.length === 0 ? (
              <p className="text-xs text-text-tertiary">
                No custom MCP servers yet. Add them in the MCP Servers page (news feeds,
                TradingView, databases…), then attach them here.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {mcpExtensions.map((e) => (
                  <label
                    key={e.name}
                    className="flex items-center gap-2 rounded-lg border border-border-secondary px-2.5 py-1.5 text-xs text-text-primary"
                  >
                    <input
                      type="checkbox"
                      checked={draft.extraExtensions.includes(e.name)}
                      onChange={() => toggleExt(e.name)}
                    />
                    <span className="truncate">{e.name}</span>
                    {!e.enabled && (
                      <span className="ml-auto text-[10px] text-text-tertiary">
                        disabled globally
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
