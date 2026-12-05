import { useCallback, useEffect, useRef, useState } from 'react';
import type { MarketSnapshot, Quote, Timeframe } from '../types';
import { isBrowserPreview } from '../branding';
import { useMt5Link } from './useMt5Link';

const POLL_INTERVAL = 4000;

const EMPTY: Omit<MarketSnapshot, 'status'> = {
  account: null,
  accountRaw: null,
  positions: [],
  orders: [],
  quotes: {},
  candles: [],
};

export interface MarketFeed extends MarketSnapshot {
  /** Poll again right away (after an order, a reconnect, …). */
  refresh: () => void;
}

/**
 * Single source of market + account data for the dashboard: the MetaTrader 5 link only.
 * There is no simulated fallback — when MT5 is unreachable the feed is `offline` and
 * carries the real error message.
 */
export function useMarketFeed(
  symbol: string,
  timeframe: Timeframe,
  watchlist: string[]
): MarketFeed {
  const { available, status: link, client } = useMt5Link();
  const [snapshot, setSnapshot] = useState<MarketSnapshot>(() => ({
    status: { source: 'offline', connected: false, detail: 'Not connected', lastUpdate: null },
    ...EMPTY,
  }));
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const watchKey = watchlist.join(',');
  const lastGood = useRef<number | null>(null);

  useEffect(() => {
    if (!available || !client) {
      const detail = isBrowserPreview()
        ? 'Browser preview — MetaTrader 5 is only available in the desktop app'
        : !link
          ? 'Starting the MetaTrader 5 link…'
          : link.phase === 'starting' || link.phase === 'initializing'
            ? link.detail
            : link.phase === 'error'
              ? 'MetaTrader 5 link failed'
              : 'MetaTrader 5 is not connected';
      setSnapshot((s) => ({
        ...s,
        ...(link?.phase === 'starting' || link?.phase === 'initializing' ? {} : EMPTY),
        status: {
          source: 'offline',
          connected: false,
          detail,
          lastUpdate: lastGood.current,
          error: link?.error ?? undefined,
        },
      }));
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const symbols = Array.from(new Set([symbol, ...watchlist]));

    const poll = async () => {
      if (cancelled) return;
      try {
        // mt5_status first: if the terminal is down nothing else is worth asking.
        const { account, raw } = await client.status();
        const [positions, orders, candles] = await Promise.all([
          client.positions(),
          client.orders().catch(() => []),
          client.candles(symbol, timeframe, 150),
        ]);
        const quotes: Record<string, Quote> = {};
        const quoteErrors: string[] = [];
        for (const s of symbols) {
          try {
            const q = await client.quote(s);
            if (q) quotes[s] = q;
          } catch (e) {
            quoteErrors.push(`${s}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        if (cancelled) return;
        lastGood.current = Date.now();
        setSnapshot({
          status: {
            source: 'mt5',
            connected: true,
            detail: `Live from MetaTrader 5 · ${account?.server || 'MT5'}${account?.login ? ` #${account.login}` : ''}`,
            lastUpdate: lastGood.current,
            error: quoteErrors.length ? quoteErrors.join(' · ') : undefined,
          },
          account,
          accountRaw: raw,
          positions,
          orders,
          quotes,
          candles,
        });
      } catch (error) {
        if (cancelled) return;
        setSnapshot((s) => ({
          ...s,
          status: {
            source: 'mt5',
            connected: false,
            detail: 'MetaTrader 5 did not answer',
            lastUpdate: lastGood.current,
            error: error instanceof Error ? error.message : String(error),
          },
        }));
      }
      if (!cancelled) timer = setTimeout(poll, POLL_INTERVAL);
    };
    void poll();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe, watchKey, client, available, link?.phase, link?.error, tick]);

  return { ...snapshot, refresh };
}
