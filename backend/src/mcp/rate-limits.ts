import type { Access } from "../core/connections/app-connections.js";

const MINUTE = 60_000;

/** How many in the last minute, by who asks. In memory: Qualnexa runs in one process. */
export function limiter(max: number) {
  let started = 0;
  let counts = new Map<string, number>();
  return (key: string, now = Date.now()): boolean => {
    if (now - started > MINUTE) { started = now; counts = new Map(); }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= max;
  };
}

export const LIMITS = { connection: 120, person: 240, workspace: 600, heavyTool: 30 };

/** The rule that a call breaks, if any. What reads a lot has a lower limit of its own. */
export function callLimits() {
  const connection = limiter(LIMITS.connection);
  const person = limiter(LIMITS.person);
  const workspace = limiter(LIMITS.workspace);
  const heavyTool = limiter(LIMITS.heavyTool);

  return (access: Access, tool: { name: string; heavy: boolean }): string | undefined => {
    if (!connection(access.connectionId)) return "app";
    if (!person(access.account.id)) return "person";
    if (!workspace(access.account.workspace)) return "space";
    if (tool.heavy && !heavyTool(`${access.connectionId}:${tool.name}`)) return "tool";
    return undefined;
  };
}
