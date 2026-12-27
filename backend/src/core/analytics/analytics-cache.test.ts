import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { one, run } from "../../infrastructure/persistence/database.js";
import { useTempDatabase } from "../../test-support/temp-database.js";
import type { ExecutionJob } from "../execution/model.js";
import { listExecutions, resetExecutionMemory, saveExecutionJob } from "../execution/execution-store.js";
import { sharedAnalytics } from "./analytics-cache.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

let database: Awaited<ReturnType<typeof useTempDatabase>>;
beforeEach(async () => { database = await useTempDatabase(); });
afterEach(async () => { resetExecutionMemory(); await database.dispose(); });

const job = (id: string): ExecutionJob => ({
  id, planId: "", projectId: "p", projectName: "P", frameworks: [], status: "PASSED", lifecycleStatus: "COMPLETED", trigger: "CI", artifacts: [],
  result: { total: 1, passed: 1, failed: 0, skipped: 0, flaky: 0, source: "junit-xml", failures: [], tests: [{ id: "t", name: "t", suite: "s", status: "PASSED", tags: [] }] },
});

test("people who ask the same share one calculation, until an execution changes", async () => {
  let calculated = 0;
  const ask = (key: string) => sharedAnalytics(INITIAL_WORKSPACE, key, () => Promise.resolve({ calculated: ++calculated }));

  assert.deepEqual(await Promise.all([ask("a"), ask("a")]), ['{"calculated":1}', '{"calculated":1}']);
  assert.equal(await ask("b"), '{"calculated":2}');
  await saveExecutionJob(job("new"));
  assert.equal(await ask("a"), '{"calculated":3}');
});

test("a failed calculation is not kept", async () => {
  await assert.rejects(sharedAnalytics(INITIAL_WORKSPACE, "fails", () => Promise.reject(new Error("no database"))));
  assert.equal(await sharedAnalytics(INITIAL_WORKSPACE, "fails", () => Promise.resolve(1)), "1");
});

test("lists do not read the tests, also of executions stored by an earlier version", async () => {
  await saveExecutionJob(job("old"));
  const stored = () => one<{ summary: string | null }>("SELECT summary FROM executions WHERE id = 'old'");
  assert.deepEqual(JSON.parse((await stored())?.summary ?? "").result.tests, []);

  await run("UPDATE executions SET summary = NULL");
  assert.equal((await listExecutions(INITIAL_WORKSPACE, {}, 10)).items[0]?.result?.total, 1);
  assert.ok((await stored())?.summary, "it is written when it is listed");
  assert.equal((await listExecutions(INITIAL_WORKSPACE, {}, 10)).items[0]?.result?.total, 1);
});
