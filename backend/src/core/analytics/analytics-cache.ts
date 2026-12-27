import { executionsVersion } from "../execution/execution-store.js";
import type { WorkspaceId } from "../workspaces/workspace.js";

/** Projects may change and periods move without a new execution. */
const MAX_AGE_MS = 15_000;
const MAX_ENTRIES = 50;

const entries = new Map<string, { version: number; at: number; json: Promise<string> }>();
let last: Promise<unknown> = Promise.resolve();

/**
 * The JSON of a calculation that reads every execution of a period, shared by
 * everyone of a space who asks the same until an execution changes. Calculations run one
 * at a time: each needs the whole period in memory.
 */
export function sharedAnalytics(workspace: WorkspaceId, question: string, calculate: () => Promise<unknown>): Promise<string> {
  const key = `${workspace} ${question}`;
  const version = executionsVersion();
  const known = entries.get(key);
  if (known && known.version === version && Date.now() - known.at < MAX_AGE_MS) return known.json;

  const json = last.then(async () => JSON.stringify(await calculate()));
  last = json.catch(() => undefined);
  entries.delete(key);
  entries.set(key, { version, at: Date.now(), json });
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value ?? "");
  // The next one asks again.
  json.catch(() => { if (entries.get(key)?.json === json) entries.delete(key); });
  return json;
}
