import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { useConfig } from '../../components/ConfigContext';
import type { ExtensionConfig } from '../../types/extensions';
import type { Candle, FeedStatus, MarketSnapshot, Quote, Timeframe } from '../types';
import { simulatedCandles, simulatedQuote } from './simulator';
import { Mt5Bridge, MT5_DEFAULT_EXTENSION_NAME } from './mt5Bridge';
import { enforceStops, loadBook, markPositions, paperAccount } from './paperBook';
import { useStoredState } from '../storage';
import { isBrowserPreview } from '../branding';

export interface FeedPreferences {
  /** Configured MCP extension that serves MT5 data. */
  mt5Extension: string;
  /** Prefer live MT5 data when that extension is enabled. */
  preferMt5: boolean;
}

export const DEFAULT_FEED_PREFS: FeedPreferences = {
  mt5Extension: MT5_DEFAULT_EXTENSION_NAME,
  preferMt5: true,
};

export function useFeedPreferences() {
  return useStoredState<FeedPreferences>('feedPrefs.v1', DEFAULT_FEED_PREFS);
}

const SIM_INTERVAL = 1500;
const MT5_INTERVAL = 4000;

/**
 * Single source of market + account data for the dashboard.
 * Uses the MT5 MCP server when it is configured and enabled, otherwise the simulator
 * with the local paper book.
 */
export function useMarketFeed(
  symbol: string,
  timeframe: Timeframe,
  watchlist: string[]
): MarketSnapshot {
  const { extensionsList } = useConfig();
  const [prefs] = useFeedPreferences();
  const [paperVersion, setPaperVersion] = useState(0);

  const mt5Extension = useMemo(() => {
    if (!prefs.preferMt5 || isBrowserPreview()) return null;
    const entry = extensionsList.find((e) => e.name === prefs.mt5Extension && e.enabled);
    if (!entry) return null;
    const { enabled: _enabled, ...config } = entry;
    return config as ExtensionConfig;
  }, [extensionsList, prefs.mt5Extension, prefs.preferMt5]);

  const [snapshot, setSnapshot] = useState<MarketSnapshot>(() => ({
    status: { source: 'simulation', connected: true, detail: 'Simulated prices', lastUpdate: null },
    account: null,
    positions: [],
    quotes: {},
    candles: [],
  }));

  const bridgeRef = useRef<Mt5Bridge | null>(null);
  const watchKey = watchlist.join(',');

  // Re-render when the paper book changes (open/close from the ticket).
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<{ key: string }>).detail?.key === 'paperBook.v1')
        setPaperVersion((v) => v + 1);
    };
    window.addEventListener('wealthagent-storage', onChange);
    return () => window.removeEventListener('wealthagent-storage', onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const symbols = Array.from(new Set([symbol, ...watchlist]));

    const runSimulation = (reason: string, error?: string) => {
      const tick = () => {
        if (cancelled) return;
        const now = Date.now();
        const quotes: Record<string, Quote> = {};
        symbols.forEach((s) => (quotes[s] = simulatedQuote(s, now)));
        const hits = enforceStops(quotes);
        hits.forEach((h) => toast.info(`Paper trade: ${h}`));
        const book = loadBook();
        const positions = markPositions(book, quotes);
        const candles: Candle[] = simulatedCandles(symbol, timeframe, 120, now);
        const status: FeedStatus = {
          source: 'simulation',
          connected: true,
          detail: reason,
          lastUpdate: now,
          error,
        };
        setSnapshot({ status, account: paperAccount(book, positions), positions, quotes, candles });
        timer = setTimeout(tick, SIM_INTERVAL);
      };
      tick();
    };

    const runMt5 = async (ext: ExtensionConfig) => {
      setSnapshot((s) => ({
        ...s,
        status: {
          source: 'mt5',
          connected: false,
          detail: `Connecting to ${ext.name}…`,
          lastUpdate: null,
        },
      }));
      try {
        if (!bridgeRef.current || bridgeRef.current.extensionName !== ext.name) {
          const bridge = new Mt5Bridge(ext);
          await bridge.connect();
          bridgeRef.current = bridge;
        }
      } catch (error) {
        bridgeRef.current = null;
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        runSimulation(`MT5 unavailable — showing simulation`, message);
        return;
      }
      const bridge = bridgeRef.current;
      const poll = async () => {
        if (cancelled || !bridge) return;
        try {
          const [account, positions, candles, ...quoteList] = await Promise.all([
            bridge.account(),
            bridge.positions(),
            bridge.candles(symbol, timeframe, 120),
            ...symbols.map((s) => bridge.quote(s).catch(() => null)),
          ]);
          if (cancelled) return;
          const quotes: Record<string, Quote> = {};
          quoteList.forEach((q, i) => {
            if (q) quotes[symbols[i]] = q;
          });
          setSnapshot({
            status: {
              source: 'mt5',
              connected: true,
              detail: `Live from MetaTrader 5 via MCP "${ext.name}"`,
              lastUpdate: Date.now(),
            },
            account,
            positions,
            quotes,
            candles,
          });
        } catch (error) {
          if (cancelled) return;
          setSnapshot((s) => ({
            ...s,
            status: {
              ...s.status,
              connected: false,
              error: error instanceof Error ? error.message : String(error),
            },
          }));
        }
        timer = setTimeout(poll, MT5_INTERVAL);
      };
      poll();
    };

    if (mt5Extension) {
      void runMt5(mt5Extension);
    } else {
      runSimulation(
        isBrowserPreview()
          ? 'Browser preview — simulated prices'
          : 'No MT5 MCP enabled — simulated prices & paper account'
      );
    }

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe, watchKey, mt5Extension, paperVersion]);

  return snapshot;
}
