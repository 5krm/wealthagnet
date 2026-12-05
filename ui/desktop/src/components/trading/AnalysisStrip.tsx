import React, { useEffect, useState } from 'react';
import { Activity, Loader2 } from 'lucide-react';
import type { Timeframe } from '../../trading/types';
import { flattenMetrics, type Metric, type Mt5Client } from '../../trading/market/mt5Bridge';

const REFRESH_MS = 30_000;

/** Indicator read-out from mt5_analyze (EMA, RSI, ATR, MACD, Bollinger…) for the chart. */
export const AnalysisStrip: React.FC<{
  client: Mt5Client | null;
  symbol: string;
  timeframe: Timeframe;
}> = ({ client, symbol, timeframe }) => {
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supported = !!client?.has('analyze');

  useEffect(() => {
    if (!client || !supported) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      setLoading(true);
      try {
        const data = await client.analyze(symbol, timeframe);
        if (cancelled) return;
        setMetrics(flattenMetrics(data, 14));
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) {
          setLoading(false);
          timer = setTimeout(run, REFRESH_MS);
        }
      }
    };
    setMetrics([]);
    void run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [client, supported, symbol, timeframe]);

  if (!supported) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border-primary pt-2 text-[11px]">
      <span className="flex items-center gap-1 font-medium text-text-secondary">
        {loading && metrics.length === 0 ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Activity className="h-3 w-3 text-gold-400" />
        )}
        mt5_analyze
      </span>
      {error ? (
        <span className="truncate text-text-danger" title={error}>
          {error.split('\n')[0]}
        </span>
      ) : (
        metrics.map((m) => (
          <span
            key={m.label}
            className="rounded-md bg-background-secondary px-1.5 py-0.5 text-text-primary wa-num"
          >
            <span className="text-text-tertiary">{m.label}</span> {m.value}
          </span>
        ))
      )}
    </div>
  );
};
