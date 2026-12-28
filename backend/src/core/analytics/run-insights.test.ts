import assert from "node:assert/strict";
import { test } from "node:test";

import type { StoredExecution } from "../execution/execution-store.js";
import type { ExecutionJob, ExecutionTestResult } from "../execution/model.js";
import { compareRuns, findFlakyTests, findSlowTests } from "./run-insights.js";

const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const DAY = 86_400_000;
type Status = ExecutionTestResult["status"];
let sequence = 0;

/** `tests`: name → status, or status and milliseconds. */
function run(daysAgo: number, tests: Record<string, Status | [Status, number]>, { environment, branch, commit, status }: { environment?: string; branch?: string; commit?: string; status?: ExecutionJob["status"] } = {}): StoredExecution {
  sequence += 1;
  const at = new Date(NOW - daysAgo * DAY).toISOString();
  const results = Object.entries(tests).map(([name, value], index) => {
    const [result, durationMs] = Array.isArray(value) ? value : [value, undefined];
    return { id: `t${index}`, name, suite: "s", status: result, durationMs, tags: [], ...(result === "FAILED" ? { failureMessage: `${name} failed` } : {}) };
  });
  const job = {
    id: `r${sequence}`, projectId: "p", projectName: "shop", status: status ?? (results.some((item) => item.status === "FAILED") ? "FAILED" : "PASSED"), environment, startedAt: at, finishedAt: at,
    ...(branch || commit ? { ci: { provider: "github", branch, commit } } : {}), result: { tests: results, failures: [] },
  } as unknown as ExecutionJob;
  return { job, createdAt: at };
}
const newest = (...runs: StoredExecution[]) => runs.sort((left, right) => right.createdAt.localeCompare(left.createdAt));

test("compare: each test has one change, the most serious first, and all are counted", () => {
  const base = run(1, { broke: "PASSED", still: "FAILED", fixed: "FAILED", slow: ["PASSED", 800], same: ["PASSED", 100], bitSlower: ["PASSED", 100], gone: "PASSED", skipped: "PASSED", never: "SKIPPED", woke: "SKIPPED" });
  const now = run(0, { same: ["PASSED", 110], bitSlower: ["PASSED", 400], slow: ["PASSED", 2_000], fixed: "FLAKY", still: "FAILED", broke: "FAILED", isNew: "PASSED", newFails: "FAILED", skipped: "SKIPPED", never: "SKIPPED", woke: "PASSED" });
  const { counts, tests } = compareRuns(base.job, now.job);
  assert.deepEqual(tests.map((item) => [item.name, item.change]), [
    ["broke", "NEW_FAILURE"], ["newFails", "FAILS_WITHOUT_BASE"], ["still", "STILL_FAILING"], ["fixed", "FIXED"], ["slow", "SLOWER"], ["gone", "NOT_RUN"], ["skipped", "NOT_RUN"], ["isNew", "ADDED"], ["woke", "ADDED"],
  ]);
  assert.deepEqual(counts, { NEW_FAILURE: 1, FAILS_WITHOUT_BASE: 1, STILL_FAILING: 1, FIXED: 1, SLOWER: 1, NOT_RUN: 2, ADDED: 2, UNCHANGED: 3 });
  assert.equal(tests[0]?.message, "broke failed");
  assert.equal(tests[3]?.message, undefined);
});

test("compare: of the examples of an outline, the one that failed counts", () => {
  const outline = (...statuses: Status[]) => ({ id: "x", result: { failures: [], tests: statuses.map((status, index) => ({ id: `${index}`, name: "pays", suite: "s", catalogTestId: "c", status, tags: [] })) } }) as unknown as ExecutionJob;
  assert.deepEqual(compareRuns(outline("PASSED", "PASSED"), outline("PASSED", "FAILED", "PASSED")).tests.map((item) => item.change), ["NEW_FAILURE"]);
});

test("flaky: a test that broke, or was fixed, once is not unstable", () => {
  const { tests } = findFlakyTests(newest(run(4, { broke: "PASSED", fixed: "FAILED" }), run(3, { broke: "PASSED", fixed: "FAILED" }), run(2, { broke: "FAILED", fixed: "PASSED" }), run(1, { broke: "FAILED", fixed: "PASSED" })));
  assert.deepEqual(tests, []);
});

test("flaky: retry, same commit or two changes, and why", () => {
  const { tests, testsChecked, testsWithFewRuns } = findFlakyTests(newest(
    run(4, { turns: "PASSED", retry: "PASSED", steady: "PASSED" }), run(3, { turns: "FAILED", retry: "FLAKY", steady: "PASSED" }), run(2, { turns: "PASSED", retry: "PASSED", steady: "PASSED", few: "PASSED", omitted: "SKIPPED" }),
    run(1.5, { commit: "PASSED" }, { commit: "abc1234" }), run(1, { commit: "FAILED" }, { commit: "abc1234" }),
  ));
  const found = new Map(tests.map((item) => [item.name, item]));
  assert.deepEqual([...found.keys()].sort(), ["commit", "retry", "turns"]);
  assert.deepEqual([found.get("turns")?.changes, found.get("turns")?.passes, found.get("turns")?.failures], [2, 2, 1]);
  assert.deepEqual([found.get("retry")?.passedOnRetry, found.get("retry")?.failures], [1, 0]);
  assert.equal(found.get("commit")?.sameCommit, true);
  assert.ok(found.get("commit")?.lastFailedExecutionId);
  assert.deepEqual([testsChecked, testsWithFewRuns], [5, 1], "what only was skipped is not checked");
});

test("flaky: failing only in one environment or branch is not being unstable", () => {
  const { tests } = findFlakyTests(newest(
    run(6, { pays: "PASSED" }, { environment: "qa" }), run(5, { pays: "FAILED" }, { environment: "dev" }), run(4, { pays: "PASSED" }, { environment: "qa" }), run(3, { pays: "FAILED" }, { environment: "dev" }),
    run(2, { logs: "PASSED" }, { branch: "main" }), run(1, { logs: "FAILED" }, { branch: "other" }), run(0, { logs: "PASSED" }, { branch: "main" }),
  ));
  assert.deepEqual(tests, []);
});

test("flaky: a run that was cancelled does not count", () => {
  assert.deepEqual(findFlakyTests(newest(run(3, { a: "PASSED" }), run(2, { a: "FAILED" }, { status: "CANCELLED" }), run(1, { a: "PASSED" }))).tests, []);
});

test("slow: median of what passed, by environment; without duration it is not zero", () => {
  const { slowest, testsMeasured, slowerThanBefore } = findSlowTests(newest(
    run(3, { a: ["PASSED", 1_000], b: ["PASSED", 50], none: "PASSED" }, { environment: "qa" }), run(2, { a: ["PASSED", 3_000], fails: ["FAILED", 30_000] }, { environment: "qa" }), run(1, { a: ["PASSED", 1_100] }, { environment: "qa" }), run(1, { a: ["PASSED", 9_000] }, { environment: "dev" }),
  ), NOW - 7 * DAY);
  assert.deepEqual(slowest.map((item) => [item.name, item.environment, item.medianMs, item.runs]), [["a", "dev", 9_000, 1], ["a", "qa", 1_100, 3], ["b", "qa", 50, 1]]);
  assert.deepEqual([testsMeasured, slowerThanBefore.length], [3, 0]);
});

test("slow: slower than before only with three runs on each side", () => {
  const before = (times: number[], name: string) => times.map((time, index) => run(8 + index, { [name]: ["PASSED", time] }));
  const now = (times: number[], name: string) => times.map((time, index) => run(1 + index, { [name]: ["PASSED", time] }));
  const { slowerThanBefore, slowest } = findSlowTests(newest(...before([800, 790, 810], "slower"), ...now([2_000, 1_900, 2_100], "slower"), ...before([800, 800], "few"), ...now([2_000, 2_000, 2_000], "few"), ...before([800, 800, 800], "gone")), NOW - 7 * DAY);
  assert.deepEqual(slowerThanBefore.map((item) => [item.name, item.previousMedianMs, item.medianMs]), [["slower", 800, 2_000]]);
  assert.equal(slowest.find((item) => item.name === "few")?.previousMedianMs, undefined);
  assert.ok(!slowest.some((item) => item.name === "gone"));
});
