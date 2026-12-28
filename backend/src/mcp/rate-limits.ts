import type { Access } from "../core/connections/app-connections.js";

export const MINUTE = 60_000;

/**
 * Where it is counted who asked how much. Qualnexa runs in one process, so it
 * is in memory; with several, another one that they share takes its place and
 * nothing else changes.
 */
export interface RateLimitStore {
  /** Counts one more in the current window of that key, and says how many there are. */
  hit(key: string, windowMs: number): Promise<number>;
}

const MAX_KEYS = 20_000;

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, { until: number; count: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async hit(key: string, windowMs: number): Promise<number> {
    const now = this.now();
    if (this.windows.size >= MAX_KEYS) for (const [item, { until }] of this.windows) if (until <= now) this.windows.delete(item);
    const window = this.windows.get(key);
    if (window && window.until > now) return ++window.count;
    this.windows.set(key, { until: now + windowMs, count: 1 });
    return 1;
  }
}

export const LIMITS = { connection: 120, person: 240, workspace: 600, heavyTool: 30 };

/** The rule that a call breaks, if any. What reads a lot has a lower limit of its own. */
export async function brokenLimit(store: RateLimitStore, access: Access, tool: { name: string; heavy: boolean }): Promise<string | undefined> {
  const over = async (key: string, max: number) => await store.hit(key, MINUTE) > max;
  if (await over(`app:${access.connectionId}`, LIMITS.connection)) return "app";
  if (await over(`person:${access.account.id}`, LIMITS.person)) return "person";
  if (await over(`space:${access.account.workspace}`, LIMITS.workspace)) return "space";
  if (tool.heavy && await over(`tool:${access.connectionId}:${tool.name}`, LIMITS.heavyTool)) return "tool";
  return undefined;
}
