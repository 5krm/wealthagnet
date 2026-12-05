import { useStoredState } from './storage';

/**
 * Operating mode of the trading agents (تفويض التنفيذ).
 *  - analysis:   read-only, agents may analyse but never send orders.
 *  - simulation: dry-run — orders are validated by the broker (mt5_trade_check) and
 *                journaled, never executed. (Id kept as 'simulation' for stored mandates.)
 *  - live:       agents may execute on the approved account inside the limits below.
 */
export type TradingMode = 'analysis' | 'simulation' | 'live';

export type ExitMode = 'trailing-guard' | 'quick-take';

export interface Mandate {
  mode: TradingMode;
  /** MT5 login the mandate applies to. Empty = no account approved yet. */
  approvedAccount: string;
  approvedServer: string;
  /** Broker symbol for gold (XAUUSD, GOLD, XAUUSD.m…). */
  primarySymbol: string;
  watchlist: string[];
  riskPerTradePct: number;
  dailyLossLimitPct: number;
  maxOpenRiskPct: number;
  maxPositions: number;
  maxLot: number;
  maxSpreadPoints: number;
  exitMode: ExitMode;
  /** Akram's law trailing guard: exit when profit falls this % below its peak. */
  drawdownGuardPct: number;
  /** Quick-take threshold in account currency (used when exitMode = quick-take). */
  quickTakeAmount: number;
  /** Minutes before/after high-impact news during which new entries are paused. */
  newsBlackoutMinutes: number;
  /** IANA zone the user wants times reported in (default Aden). */
  reportTimezone: string;
  /** Hours offset of the broker server from UTC (MT5 servers are commonly UTC+2/+3). */
  serverUtcOffset: number;
  language: 'ar' | 'en';
  updatedAt: number;
}

export const DEFAULT_MANDATE: Mandate = {
  mode: 'analysis',
  approvedAccount: '',
  approvedServer: '',
  primarySymbol: 'XAUUSD',
  watchlist: ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'US30', 'BTCUSD'],
  riskPerTradePct: 0.5,
  dailyLossLimitPct: 2,
  maxOpenRiskPct: 1.5,
  maxPositions: 3,
  maxLot: 0.01,
  maxSpreadPoints: 40,
  exitMode: 'trailing-guard',
  drawdownGuardPct: 10,
  quickTakeAmount: 1,
  newsBlackoutMinutes: 15,
  reportTimezone: 'Asia/Aden',
  serverUtcOffset: 2,
  language: 'ar',
  updatedAt: 0,
};

export function useMandate() {
  return useStoredState<Mandate>('mandate.v1', DEFAULT_MANDATE);
}

export const MODE_META: Record<
  TradingMode,
  { label: string; labelAr: string; description: string; tone: 'info' | 'warning' | 'danger' }
> = {
  analysis: {
    label: 'Analysis only',
    labelAr: 'تحليل فقط',
    description: 'Agents read markets and the account but never send orders.',
    tone: 'info',
  },
  simulation: {
    label: 'Dry-run',
    labelAr: 'فحص بلا تنفيذ',
    description:
      'Orders are only validated with the broker (mt5_trade_check) and journaled — nothing is executed.',
    tone: 'warning',
  },
  live: {
    label: 'Live execution',
    labelAr: 'تنفيذ حقيقي',
    description: 'Agents may execute on the approved account within the limits of this mandate.',
    tone: 'danger',
  },
};

/** Plain-text mandate block injected into every agent's instructions. */
export function mandateToPrompt(m: Mandate): string {
  const account = m.approvedAccount
    ? `${m.approvedAccount}${m.approvedServer ? ` @ ${m.approvedServer}` : ''}`
    : 'NONE — no account approved; do not send orders';
  const exit =
    m.exitMode === 'quick-take'
      ? `Akram's law quick-take: close as soon as net profit ≥ ${m.quickTakeAmount} (account currency)`
      : `Akram's law trailing guard: after the first positive net profit, close when profit ≤ peak × ${(
          1 -
          m.drawdownGuardPct / 100
        ).toFixed(2)}`;
  return [
    '## Active mandate (set by the user in the WealthAgent dashboard)',
    `- Mode: ${m.mode.toUpperCase()} — ${MODE_META[m.mode].description}`,
    `- Approved account: ${account}`,
    `- Primary symbol: ${m.primarySymbol}; watchlist: ${m.watchlist.join(', ')}`,
    `- Risk per trade: ${m.riskPerTradePct}% of equity; daily loss limit: ${m.dailyLossLimitPct}%; max open risk: ${m.maxOpenRiskPct}%`,
    `- Max simultaneous positions: ${m.maxPositions}; max lot per order: ${m.maxLot}; max spread: ${m.maxSpreadPoints} points`,
    `- Exit policy: ${exit}`,
    `- Pause new entries ${m.newsBlackoutMinutes} minutes before and after high-impact news`,
    `- Report times in ${m.reportTimezone} and broker server time (UTC${m.serverUtcOffset >= 0 ? '+' : ''}${m.serverUtcOffset})`,
    `- Reply language: ${m.language === 'ar' ? 'Arabic' : 'English'}`,
    m.mode !== 'live'
      ? '- You are NOT authorised to send, modify or close real orders in this mode.'
      : '- Execution is authorised ONLY on the approved account and only inside these limits. Reconcile every order with the broker.',
  ].join('\n');
}
