import { useCallback, useState } from "react";

/**
 * What the person was looking at, kept for this browser tab: leaving a screen
 * and coming back, or reloading, opens it where it was.
 */
const PREFIX = "qualnexa-at:";

export function recall<T>(key: string, fallback: T): T {
  try {
    const stored = sessionStorage.getItem(PREFIX + key);
    return stored === null ? fallback : (JSON.parse(stored) as T);
  } catch {
    return fallback;
  }
}

export function remember(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined || value === "") sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Without storage the screen opens as the first time.
  }
}

/** On signing out: the next person must not see it. */
export function forgetAll(): void {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

/** Like useState, but it is still there after leaving the screen. */
export function useRemembered<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => recall(key, fallback));
  const change = useCallback((next: T) => { remember(key, next); setValue(next); }, [key]);
  return [value, change];
}
