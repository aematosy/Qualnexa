import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type {
  DashboardOverview,
  DashboardPeriod,
} from "../../types/analytics";

const ACTIVE_REFRESH_MS = 5_000;
const IDLE_REFRESH_MS = 30_000;

/**
 * Loads GET /api/analytics/dashboard for the period, keeps the last data
 * while refreshing, and polls: fast while executions are active, slow
 * otherwise. `refreshKey` forces a reload (e.g. when an execution ends).
 */
export function useDashboard(
  days: DashboardPeriod,
  refreshKey: number,
) {
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);

    try {
      const query = new URLSearchParams({
        days: String(days),
        tzOffsetMinutes: String(new Date().getTimezoneOffset()),
      });
      const response = await fetch(`/api/analytics/dashboard?${query.toString()}`);

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? `Dashboard request failed (${response.status}).`);
      }

      const overview = (await response.json()) as DashboardOverview;

      if (id === requestId.current) {
        setData(overview);
        setError(null);
      }
    } catch (cause) {
      if (id === requestId.current) {
        setError(cause instanceof Error ? cause.message : "Unable to load the dashboard.");
      }
    } finally {
      if (id === requestId.current) {
        setLoading(false);
      }
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const hasActive = (data?.active.length ?? 0) > 0;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void load();
      }
    }, hasActive ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS);

    return () => window.clearInterval(timer);
  }, [load, hasActive]);

  return { data, loading, error, reload: load };
}

/** Current time, ticking every `intervalMs` while `enabled`. */
export function useNow(
  enabled: boolean,
  intervalMs = 1_000,
): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, intervalMs]);

  return now;
}
