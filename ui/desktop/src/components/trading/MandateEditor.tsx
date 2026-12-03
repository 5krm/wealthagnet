import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { Field, GhostButton, GoldButton, inputClass } from './ui';
import { DEFAULT_MANDATE, MODE_META, type Mandate, type TradingMode } from '../../trading/mandate';
import type { AccountSnapshot } from '../../trading/types';
import { cn } from '../../utils';

export const MandateEditor: React.FC<{
  open: boolean;
  onClose: () => void;
  mandate: Mandate;
  onSave: (m: Mandate) => void;
  account: AccountSnapshot | null;
}> = ({ open, onClose, mandate, onSave, account }) => {
  const [draft, setDraft] = useState<Mandate>(mandate);
  useEffect(() => {
    if (open) setDraft(mandate);
  }, [open, mandate]);

  const set = <K extends keyof Mandate>(key: K, value: Mandate[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const num = (key: keyof Mandate) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(key, Number(e.target.value) as never);

  const liveBlocked = draft.mode === 'live' && !draft.approvedAccount.trim();
  const accountMismatch =
    draft.mode === 'live' &&
    account &&
    account.login &&
    account.tradeMode !== 'simulation' &&
    draft.approvedAccount.trim() &&
    account.login !== draft.approvedAccount.trim();

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="xl"
      title="Trading mandate · التفويض"
      subtitle="The account, limits and exit policy every agent must obey. Injected into each agent session at launch."
      footer={
        <>
          <GhostButton onClick={() => setDraft(DEFAULT_MANDATE)}>Reset to defaults</GhostButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <GoldButton
            disabled={liveBlocked}
            onClick={() => {
              onSave({ ...draft, updatedAt: Date.now() });
              onClose();
            }}
          >
            Save mandate
          </GoldButton>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {(Object.keys(MODE_META) as TradingMode[]).map((mode) => {
            const meta = MODE_META[mode];
            const active = draft.mode === mode;
            return (
              <button
                key={mode}
                onClick={() => set('mode', mode)}
                className={cn(
                  'text-left rounded-xl border px-3 py-2.5 transition-colors',
                  active
                    ? mode === 'live'
                      ? 'border-border-danger bg-background-danger/10'
                      : 'border-gold-400/60 bg-gold-400/10'
                    : 'border-border-secondary hover:bg-background-tertiary'
                )}
              >
                <div className="text-sm font-semibold text-text-primary">
                  {meta.label}{' '}
                  <span className="text-text-secondary font-normal">· {meta.labelAr}</span>
                </div>
                <div className="text-xs text-text-secondary mt-0.5">{meta.description}</div>
              </button>
            );
          })}
        </div>

        {draft.mode === 'live' && (
          <div className="flex gap-2 rounded-xl border border-border-danger/40 bg-background-danger/10 p-3 text-xs text-text-primary">
            <AlertTriangle className="w-4 h-4 text-text-danger flex-shrink-0 mt-0.5" />
            <div>
              Live mode lets execution agents send real orders on the approved account. Leveraged
              trading can lose more than you expect — start on a demo account, keep the per-trade
              risk small, and verify every order in MT5.
              {liveBlocked && (
                <div className="mt-1 font-semibold text-text-danger">
                  Enter the approved MT5 login first.
                </div>
              )}
              {accountMismatch && (
                <div className="mt-1 font-semibold text-text-danger">
                  Connected account {account?.login} differs from the approved login — agents will
                  refuse to trade.
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field
            label="Approved MT5 login"
            hint={account?.login ? `Connected: ${account.login} (${account.tradeMode})` : undefined}
          >
            <input
              className={inputClass}
              value={draft.approvedAccount}
              onChange={(e) => set('approvedAccount', e.target.value)}
              placeholder="e.g. 51234567"
            />
          </Field>
          <Field label="Broker server">
            <input
              className={inputClass}
              value={draft.approvedServer}
              onChange={(e) => set('approvedServer', e.target.value)}
              placeholder="e.g. ICMarkets-Demo"
            />
          </Field>
          <Field label="Gold symbol at broker">
            <input
              className={inputClass}
              value={draft.primarySymbol}
              onChange={(e) => set('primarySymbol', e.target.value.trim())}
            />
          </Field>
          <Field label="Watchlist (comma separated)">
            <input
              className={inputClass}
              value={draft.watchlist.join(', ')}
              onChange={(e) =>
                set(
                  'watchlist',
                  e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                )
              }
            />
          </Field>
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-text-tertiary mb-2">
            Risk limits
          </h4>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Field label="Risk per trade (% equity)">
              <input
                type="number"
                step="0.1"
                min="0"
                className={inputClass}
                value={draft.riskPerTradePct}
                onChange={num('riskPerTradePct')}
              />
            </Field>
            <Field label="Daily loss limit (%)">
              <input
                type="number"
                step="0.1"
                min="0"
                className={inputClass}
                value={draft.dailyLossLimitPct}
                onChange={num('dailyLossLimitPct')}
              />
            </Field>
            <Field label="Max open risk (%)">
              <input
                type="number"
                step="0.1"
                min="0"
                className={inputClass}
                value={draft.maxOpenRiskPct}
                onChange={num('maxOpenRiskPct')}
              />
            </Field>
            <Field label="Max positions">
              <input
                type="number"
                min="0"
                className={inputClass}
                value={draft.maxPositions}
                onChange={num('maxPositions')}
              />
            </Field>
            <Field label="Max lot per order">
              <input
                type="number"
                step="0.01"
                min="0"
                className={inputClass}
                value={draft.maxLot}
                onChange={num('maxLot')}
              />
            </Field>
            <Field label="Max spread (points)">
              <input
                type="number"
                min="0"
                className={inputClass}
                value={draft.maxSpreadPoints}
                onChange={num('maxSpreadPoints')}
              />
            </Field>
            <Field label="News blackout (± minutes)">
              <input
                type="number"
                min="0"
                className={inputClass}
                value={draft.newsBlackoutMinutes}
                onChange={num('newsBlackoutMinutes')}
              />
            </Field>
            <Field label="Broker server UTC offset (h)">
              <input
                type="number"
                step="1"
                className={inputClass}
                value={draft.serverUtcOffset}
                onChange={num('serverUtcOffset')}
              />
            </Field>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-text-tertiary mb-2">
            Exit policy · قانون أكرم
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Exit mode">
              <select
                className={inputClass}
                value={draft.exitMode}
                onChange={(e) => set('exitMode', e.target.value as Mandate['exitMode'])}
              >
                <option value="trailing-guard">Trailing guard (drawdown from peak profit)</option>
                <option value="quick-take">Quick-take at a fixed net profit</option>
              </select>
            </Field>
            {draft.exitMode === 'trailing-guard' ? (
              <Field
                label="Guard: exit when profit falls (%) below peak"
                hint={`Exit level = peak × ${(1 - draft.drawdownGuardPct / 100).toFixed(2)}`}
              >
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="90"
                  className={inputClass}
                  value={draft.drawdownGuardPct}
                  onChange={num('drawdownGuardPct')}
                />
              </Field>
            ) : (
              <Field
                label="Quick-take threshold (account currency)"
                hint="Close on the first valid quote whose NET profit reaches it"
              >
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className={inputClass}
                  value={draft.quickTakeAmount}
                  onChange={num('quickTakeAmount')}
                />
              </Field>
            )}
            <Field label="Agent reply language">
              <select
                className={inputClass}
                value={draft.language}
                onChange={(e) => set('language', e.target.value as Mandate['language'])}
              >
                <option value="ar">العربية (Arabic)</option>
                <option value="en">English</option>
              </select>
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
};
