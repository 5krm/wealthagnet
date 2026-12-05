import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import type { AccountSnapshot } from '../../trading/types';
import type { Mt5Client } from '../../trading/market/mt5Bridge';
import {
  checkTrade,
  describeIntent,
  executeTrade,
  expectedAccount,
  newRequestId,
  type TradeIntent,
  type TradeOutcome,
} from '../../trading/market/mt5Trading';
import { makeId, readStored, writeStored } from '../../trading/storage';
import { newJournalEntry, type JournalEntry } from '../../trading/journal';
import { Modal } from './Modal';
import { GhostButton, GoldButton, Pill } from './ui';
import { cn } from '../../utils';

type Stage = 'checking' | 'checked' | 'executing' | 'done';

function journal(intent: TradeIntent, outcome: TradeOutcome, executed: boolean) {
  const entries = readStored<JournalEntry[]>('journal.v1', []);
  const kind = outcome.state === 'failed' ? 'error' : executed ? 'trade' : 'idea';
  const e = newJournalEntry(kind, intent.symbol ?? '');
  e.id = makeId(kind === 'trade' ? 'T' : kind === 'error' ? 'E' : 'I');
  e.title = `${executed ? 'MT5 order' : 'MT5 check'} · ${intent.action}`;
  e.decision = describeIntent(intent);
  e.evidence = [
    `status: ${outcome.status}`,
    outcome.retcode && `retcode: ${outcome.retcode}`,
    outcome.order && `order: ${outcome.order}`,
    outcome.deal && `deal: ${outcome.deal}`,
    outcome.requestId && `request_id: ${outcome.requestId}`,
    outcome.message && `message: ${outcome.message}`,
  ]
    .filter(Boolean)
    .join('\n');
  e.tags = ['mt5', executed ? 'executed' : 'dry-run', intent.action];
  writeStored('journal.v1', [e, ...entries]);
}

const OutcomeView: React.FC<{ outcome: TradeOutcome; title: string }> = ({ outcome, title }) => {
  const [raw, setRaw] = useState(false);
  const tone =
    outcome.state === 'ok' ? 'success' : outcome.state === 'pending' ? 'warning' : 'danger';
  const Icon =
    outcome.state === 'ok' ? CheckCircle2 : outcome.state === 'pending' ? Loader2 : XCircle;
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 rounded-xl border p-3',
        tone === 'success'
          ? 'border-border-success/30 bg-background-success/10'
          : tone === 'warning'
            ? 'border-border-warning/30 bg-background-warning/10'
            : 'border-border-danger/30 bg-background-danger/10'
      )}
    >
      <div className="flex items-center gap-2">
        <Icon className={cn('h-4 w-4', outcome.state === 'pending' && 'animate-spin')} />
        <span className="font-semibold text-text-primary">{title}</span>
        <Pill tone={tone}>{outcome.status}</Pill>
        {outcome.retcode && <span className="text-text-tertiary">retcode {outcome.retcode}</span>}
      </div>
      {outcome.message && (
        <div className="whitespace-pre-wrap text-text-primary">{outcome.message}</div>
      )}
      <div className="flex flex-wrap gap-3 text-text-secondary wa-num">
        {outcome.order && <span>order #{outcome.order}</span>}
        {outcome.deal && <span>deal #{outcome.deal}</span>}
        {outcome.requestId && <span>request_id {outcome.requestId}</span>}
      </div>
      {outcome.raw !== null && outcome.raw !== undefined && (
        <button
          className="self-start text-[11px] text-text-tertiary hover:text-text-primary"
          onClick={() => setRaw((v) => !v)}
        >
          {raw ? 'Hide server response' : 'Show server response'}
        </button>
      )}
      {raw && (
        <pre className="max-h-48 overflow-auto rounded-lg bg-background-secondary p-2 font-mono text-[11px] text-text-secondary">
          {JSON.stringify(outcome.raw, null, 2)}
        </pre>
      )}
    </div>
  );
};

/**
 * check → confirm → execute → status for any MT5 order action.
 * `dryRun` stops after the broker check (mandate mode "Dry-run").
 */
export const TradeFlowModal: React.FC<{
  intent: TradeIntent | null;
  client: Mt5Client | null;
  account: AccountSnapshot | null;
  accountRaw: Record<string, unknown> | null;
  dryRun: boolean;
  digits?: number;
  onClose: () => void;
  onDone?: (outcome: TradeOutcome) => void;
}> = ({ intent, client, account, accountRaw, dryRun, digits = 2, onClose, onDone }) => {
  const [stage, setStage] = useState<Stage>('checking');
  const [check, setCheck] = useState<TradeOutcome | null>(null);
  const [result, setResult] = useState<TradeOutcome | null>(null);
  const [ack, setAck] = useState(false);
  const requestId = useRef<string>('');
  const expected = expectedAccount(accountRaw);
  const isReal = !!account && /real|live/i.test(account.tradeMode);

  useEffect(() => {
    if (!intent || !client) return;
    let cancelled = false;
    setStage('checking');
    setCheck(null);
    setResult(null);
    setAck(false);
    // One request_id per intended order: a retry after "unknown" reuses it.
    requestId.current = newRequestId();
    void (async () => {
      let outcome: TradeOutcome;
      try {
        outcome = await checkTrade(client, intent);
      } catch (e) {
        outcome = {
          state: 'failed',
          status: 'error',
          message: e instanceof Error ? e.message : String(e),
          retcode: '',
          order: '',
          deal: '',
          requestId: '',
          raw: null,
        };
      }
      if (cancelled) return;
      setCheck(outcome);
      setStage('checked');
      if (dryRun) journal(intent, outcome, false);
    })();
    return () => {
      cancelled = true;
    };
  }, [intent, client, dryRun]);

  const execute = async () => {
    if (!intent || !client || !expected) return;
    setStage('executing');
    const outcome = await executeTrade(client, intent, expected, {
      requestId: requestId.current,
      onProgress: setResult,
    }).catch((e): TradeOutcome => ({
      state: 'failed',
      status: 'error',
      message: e instanceof Error ? e.message : String(e),
      retcode: '',
      order: '',
      deal: '',
      requestId: requestId.current,
      raw: null,
    }));
    setResult(outcome);
    setStage('done');
    journal(intent, outcome, true);
    onDone?.(outcome);
  };

  const canExecute =
    !dryRun && stage === 'checked' && check?.state === 'ok' && !!expected && (!isReal || ack);

  return (
    <Modal
      open={!!intent}
      onClose={stage === 'executing' ? () => undefined : onClose}
      width="md"
      title={dryRun ? 'Broker check (dry-run)' : 'Confirm MT5 order'}
      subtitle={intent ? describeIntent(intent, digits) : undefined}
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <GhostButton onClick={onClose} disabled={stage === 'executing'}>
            {stage === 'done' || dryRun ? 'Close' : 'Cancel'}
          </GhostButton>
          {!dryRun && stage !== 'done' && (
            <GoldButton onClick={() => void execute()} disabled={!canExecute}>
              {stage === 'executing' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              Send to MetaTrader 5
            </GoldButton>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-xs">
        {!client && <div className="text-text-danger">MetaTrader 5 is not connected.</div>}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl bg-background-secondary p-3 wa-num">
          <span className="text-text-secondary">Account</span>
          <span className="text-right text-text-primary">
            {expected ? `#${String(expected.login)} · ${String(expected.server)}` : 'unknown'}
          </span>
          <span className="text-text-secondary">Account type</span>
          <span
            className={cn(
              'text-right',
              isReal ? 'text-text-danger font-semibold' : 'text-text-primary'
            )}
          >
            {account?.tradeMode ?? '—'}
          </span>
        </div>
        {stage === 'checking' && (
          <div className="flex items-center gap-2 text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin" /> Running mt5_trade_check…
          </div>
        )}
        {check && <OutcomeView outcome={check} title="mt5_trade_check" />}
        {!dryRun && !expected && stage === 'checked' && (
          <div className="flex items-center gap-2 text-text-danger">
            <AlertTriangle className="h-4 w-4" /> mt5_status did not report login/server — execution
            is blocked.
          </div>
        )}
        {!dryRun && isReal && stage === 'checked' && check?.state === 'ok' && (
          <label className="flex items-start gap-2 rounded-lg border border-border-danger/40 bg-background-danger/10 p-2 text-text-primary">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            This is a REAL-money account. I confirm this order.
          </label>
        )}
        {result && <OutcomeView outcome={result} title="mt5_trade_execute" />}
        {dryRun && stage === 'checked' && (
          <p className="text-text-tertiary">
            Mandate mode is Dry-run: the order was only validated and journaled. Switch the mandate
            to Live execution to send orders.
          </p>
        )}
      </div>
    </Modal>
  );
};
