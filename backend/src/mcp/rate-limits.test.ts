import assert from "node:assert/strict";
import { test } from "node:test";

import type { Access } from "../core/connections/app-connections.js";
import { brokenLimit, InMemoryRateLimitStore, LIMITS, MINUTE, type RateLimitStore } from "./rate-limits.js";

const access = { connectionId: "c", client: "x", account: { id: "ana", workspace: "s" }, scopes: [] } as unknown as Access;

test("in memory: each key has its own minute", async () => {
  let now = 0;
  const store = new InMemoryRateLimitStore(() => now);
  assert.deepEqual([await store.hit("a", MINUTE), await store.hit("a", MINUTE), await store.hit("b", MINUTE)], [1, 2, 1]);
  now = MINUTE;
  assert.equal(await store.hit("a", MINUTE), 1);
});

test("the rules do not know where it is counted", async () => {
  const keys: string[] = [];
  const elsewhere = (over: string): RateLimitStore => ({ hit: async (key) => { keys.push(key); return key.startsWith(over) ? 1_000_000 : 1; } });
  const heavy = { name: "get_execution_logs", heavy: true };
  for (const [over, rule] of [["app:", "app"], ["person:", "person"], ["space:", "space"], ["tool:", "tool"], ["none", undefined]] as const) assert.equal(await brokenLimit(elsewhere(over), access, heavy), rule);
  assert.ok(keys.includes("app:c") && keys.includes("person:ana") && keys.includes("space:s") && keys.includes("tool:c:get_execution_logs"));
  assert.deepEqual(LIMITS, { connection: 120, person: 240, workspace: 600, heavyTool: 30 });
});
