import { useCallback, useEffect, useRef, useState } from 'react';

const PREFIX = 'wealthagent.';
const EVENT = 'wealthagent-storage';

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as T;
    if (
      fallback &&
      typeof fallback === 'object' &&
      !Array.isArray(fallback) &&
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      // Merge so newly added fields get their defaults after an upgrade.
      return { ...fallback, ...parsed };
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export function writeStored<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { key } }));
  } catch (error) {
    console.error(`[wealthagent] failed to persist ${key}`, error);
  }
}

function readStoredOr<T>(key: string, current: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw === null ? current : (JSON.parse(raw) as T);
  } catch {
    return current;
  }
}

/**
 * React state persisted to localStorage and kept in sync across every component
 * (and window) that uses the same key.
 */
export function useStoredState<T>(
  key: string,
  fallback: T
): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    const sync = (event: Event) => {
      const detailKey = (event as CustomEvent<{ key: string }>).detail?.key;
      if (detailKey === key) setValue(readStored(key, fallback));
    };
    const syncStorage = (event: StorageEvent) => {
      if (event.key === PREFIX + key) setValue(readStored(key, fallback));
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', syncStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', syncStorage);
    };
    // fallback is intentionally excluded: callers pass literals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = useCallback(
    (next: T | ((prev: T) => T)) => {
      // Resolve against the freshest persisted value (another component may have written it),
      // then persist outside of React's state updater so listeners never update mid-render.
      const prev = readStoredOr(key, latest.current);
      const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      latest.current = resolved;
      setValue(resolved);
      writeStored(key, resolved);
    },
    [key]
  );

  return [value, update];
}

export function makeId(prefix: string): string {
  const d = new Date();
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}
