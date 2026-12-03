/** Pure risk helpers shared by the dashboard widgets and the position-size calculator. */

export interface SymbolSpec {
  symbol: string;
  /** Units per 1.0 lot (XAUUSD is usually 100 oz). */
  contractSize: number;
  /** Price digits. */
  digits: number;
  volumeStep: number;
  volumeMin: number;
  volumeMax: number;
}

export const DEFAULT_SPECS: Record<string, SymbolSpec> = {
  XAUUSD: {
    symbol: 'XAUUSD',
    contractSize: 100,
    digits: 2,
    volumeStep: 0.01,
    volumeMin: 0.01,
    volumeMax: 50,
  },
  EURUSD: {
    symbol: 'EURUSD',
    contractSize: 100000,
    digits: 5,
    volumeStep: 0.01,
    volumeMin: 0.01,
    volumeMax: 100,
  },
  GBPUSD: {
    symbol: 'GBPUSD',
    contractSize: 100000,
    digits: 5,
    volumeStep: 0.01,
    volumeMin: 0.01,
    volumeMax: 100,
  },
  USDJPY: {
    symbol: 'USDJPY',
    contractSize: 100000,
    digits: 3,
    volumeStep: 0.01,
    volumeMin: 0.01,
    volumeMax: 100,
  },
  US30: {
    symbol: 'US30',
    contractSize: 1,
    digits: 1,
    volumeStep: 0.1,
    volumeMin: 0.1,
    volumeMax: 100,
  },
  BTCUSD: {
    symbol: 'BTCUSD',
    contractSize: 1,
    digits: 2,
    volumeStep: 0.01,
    volumeMin: 0.01,
    volumeMax: 10,
  },
};

export function specFor(symbol: string): SymbolSpec {
  const key = Object.keys(DEFAULT_SPECS).find((k) => symbol.toUpperCase().startsWith(k));
  return key ? { ...DEFAULT_SPECS[key], symbol } : { ...DEFAULT_SPECS.XAUUSD, symbol };
}

export interface SizingInput {
  equity: number;
  riskPct: number;
  entry: number;
  stop: number;
  /** Extra cost per lot (commission + expected slippage) in account currency. */
  costPerLot: number;
  spec: SymbolSpec;
  maxLot?: number;
  /** Quote→account currency rate (1 for USD-quoted symbols on USD accounts). */
  quoteToAccount?: number;
}

export interface SizingResult {
  budget: number;
  lossPerLot: number;
  rawLots: number;
  lots: number;
  estimatedRisk: number;
  blocked: string | null;
  /** Set when the risk-based lot was reduced by the mandate max lot or the broker max volume. */
  cappedBy: 'mandate' | 'broker' | null;
}

/** Risk-first lot sizing as described in the risk-position-sizing skill. */
export function sizePosition(input: SizingInput): SizingResult {
  const rate = input.quoteToAccount ?? 1;
  const budget = (input.equity * input.riskPct) / 100;
  const distance = Math.abs(input.entry - input.stop);
  const lossPerLot = distance * input.spec.contractSize * rate + input.costPerLot;
  if (!(distance > 0) || !(lossPerLot > 0)) {
    return {
      budget,
      lossPerLot: 0,
      rawLots: 0,
      lots: 0,
      estimatedRisk: 0,
      blocked: 'Stop must differ from entry',
      cappedBy: null,
    };
  }
  const rawLots = budget / lossPerLot;
  const step = input.spec.volumeStep;
  let lots = Math.floor(rawLots / step + 1e-9) * step;
  let cappedBy: SizingResult['cappedBy'] = null;
  if (input.maxLot !== undefined && lots > input.maxLot) {
    lots = input.maxLot;
    cappedBy = 'mandate';
  }
  if (lots > input.spec.volumeMax) {
    lots = input.spec.volumeMax;
    cappedBy = 'broker';
  }
  lots = Number(lots.toFixed(4));
  let blocked: string | null = null;
  if (lots < input.spec.volumeMin) {
    blocked = `Minimum volume ${input.spec.volumeMin} would risk ${(
      input.spec.volumeMin * lossPerLot
    ).toFixed(2)} > budget ${budget.toFixed(2)} — skip this trade`;
    lots = 0;
  }
  return { budget, lossPerLot, rawLots, lots, estimatedRisk: lots * lossPerLot, blocked, cappedBy };
}

/** Akram's law trailing guard state for one position or basket. */
export interface GuardState {
  peak: number | null;
  exitLevel: number | null;
  triggered: boolean;
}

export function evaluateGuard(
  profit: number,
  prevPeak: number | null,
  guardPct: number
): GuardState {
  const peak = profit > 0 ? Math.max(prevPeak ?? 0, profit) : prevPeak;
  const exitLevel = peak !== null && peak > 0 ? peak * (1 - guardPct / 100) : null;
  const triggered = exitLevel !== null && profit <= exitLevel;
  return { peak, exitLevel, triggered };
}

export function breakEvenWinRate(avgWin: number, avgLoss: number): number {
  const loss = Math.abs(avgLoss);
  if (loss + avgWin <= 0) return 0;
  return loss / (loss + avgWin);
}

export function formatMoney(
  value: number | null | undefined,
  currency = 'USD',
  digits = 2
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${currency}`;
  }
}

export function formatPrice(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
