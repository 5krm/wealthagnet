import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Mt5LinkState } from '../../mt5/types';
import { DEFAULT_MT5_LINK_SETTINGS } from '../../mt5/types';
import { Mt5Client, getMt5Api, MT5_DEFAULT_EXTENSION_NAME } from './mt5Bridge';

/**
 * Shared view of the main-process MT5 link (settings, phase, real error, tool list).
 * One IPC subscription for the whole renderer.
 */
let cached: Mt5LinkState | null = null;
const listeners = new Set<() => void>();
let subscribed = false;
let inflight: Promise<Mt5LinkState | null> | null = null;

function notify() {
  listeners.forEach((l) => l());
}

export function refreshMt5Link(): Promise<Mt5LinkState | null> {
  const api = getMt5Api();
  if (!api) return Promise.resolve(null);
  if (inflight) return inflight;
  inflight = api
    .getState()
    .then((s) => {
      cached = s;
      notify();
      return s;
    })
    .catch(() => cached)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Store a state returned by a mutating IPC call (save / connect / disconnect). */
export function setMt5LinkState(state: Mt5LinkState) {
  cached = state;
  notify();
}

function ensureSubscribed() {
  if (subscribed) return;
  const api = getMt5Api();
  if (!api) return;
  subscribed = true;
  api.onStatus((status) => {
    if (cached) cached = { ...cached, status };
    notify();
    // Tool list changes on (re)connect.
    void refreshMt5Link();
  });
  void refreshMt5Link();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  ensureSubscribed();
  return () => listeners.delete(cb);
}

export function useMt5Link() {
  const state = useSyncExternalStore(subscribe, () => cached);
  useEffect(() => {
    ensureSubscribed();
  }, []);
  const api = getMt5Api();
  const ready = state?.status.phase === 'ready';
  const client = useMemo(
    () => (api && state && ready ? new Mt5Client(api, state.tools) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, ready, state?.tools]
  );
  return {
    available: api !== null,
    state,
    settings: state?.settings ?? DEFAULT_MT5_LINK_SETTINGS,
    status: state?.status ?? null,
    client,
    extensionName: state?.settings.extensionName || MT5_DEFAULT_EXTENSION_NAME,
  };
}

/** For tests. */
export function __resetMt5LinkStore() {
  cached = null;
  subscribed = false;
  inflight = null;
  listeners.clear();
}
