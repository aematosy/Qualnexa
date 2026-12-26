import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionTestResult,
} from "../execution/model.js";

import type {
  StoredExecution,
} from "../execution/execution-store.js";

import {
  buildComparison,
  ComparisonError,
  NO_VALUE,
} from "./comparison-analytics.js";

import {
  buildTestHistory,
} from "./test-history.js";

import {
  testKeyOf,
} from "./test-identity.js";

const now = Date.parse("2026-12-06T12:00:00.000Z");
let sequence = 0;

function result(name: string, status: ExecutionTestResult["status"], durationMs = 100, catalogTestId?: string, suite = "cart.spec.ts"): ExecutionTestResult {
  return { id: `r:${name}:${sequence}`, name, suite, status, tags: [], durationMs, catalogTestId, ...(status === "FAILED" ? { failureMessage: `Expected 1 but was 0 (${name})` } : {}) };
}

/** One stored execution `hoursAgo` before now. */
function run(hoursAgo: number, options: {
  environment?: string;
  branch?: string;
  status?: ExecutionJobStatus;
  tests: ExecutionTestResult[];
  trigger?: ExecutionJob["trigger"];
  durationMs?: number;
}): StoredExecution {
  sequence += 1;
  const createdAt = new Date(now - hoursAgo * 3_600_000).toISOString();
  const failed = options.tests.filter((item) => item.status === "FAILED");
  const status = options.status ?? (failed.length > 0 ? "FAILED" : "PASSED");
  const job: ExecutionJob = {
    id: `e${sequence}`,
    planId: "p",
    projectId: "web",
    projectName: "checkout-web",
    frameworks: ["Playwright"],
    environment: options.environment,
    status,
    lifecycleStatus: "COMPLETED",
    trigger: options.trigger ?? (options.branch ? "CI" : "MANUAL"),
    startedAt: createdAt,
    finishedAt: createdAt,
    durationMs: options.durationMs ?? 1_000,
    artifacts: [],
    ...(options.branch ? { ci: { provider: "github", branch: options.branch, files: { results: 1, artifacts: 0 } } } : {}),
    result: {
      total: options.tests.length,
      passed: options.tests.filter((item) => item.status === "PASSED" || item.status === "FLAKY").length,
      failed: failed.length,
      skipped: options.tests.filter((item) => item.status === "SKIPPED").length,
      flaky: options.tests.filter((item) => item.status === "FLAKY").length,
      source: "junit",
      tests: options.tests,
      failures: failed.map((item) => ({ testId: item.id, testName: item.name, suite: item.suite, category: "ASSERTION" as const, message: item.failureMessage ?? "failed" })),
    },
  } as ExecutionJob;
  return { job, createdAt };
}

const options = { dimension: "environment" as const, days: 14, tzOffsetMinutes: 0, now };

test("values per environment: executions, pass rate, last status and the no-environment bucket", () => {
  const executions = [
    run(1, { environment: "staging", tests: [result("pays", "FAILED")] }),
    run(2, { environment: "qa", tests: [result("pays", "PASSED")] }),
    run(3, { environment: "staging", tests: [result("pays", "PASSED")] }),
    run(4, { environment: "qa", tests: [result("pays", "PASSED")] }),
    run(5, { tests: [result("pays", "PASSED")] }),
    run(6, { environment: "qa", status: "CANCELLED", tests: [] }),
    run(6, { environment: "qa", status: "NO_RESULTS", tests: [] }),
    run(24 * 30, { environment: "qa", tests: [result("pays", "FAILED")] }),
  ];

  const overview = buildComparison(executions, options);
  const byValue = Object.fromEntries(overview.values.map((item) => [item.value, item]));
  assert.deepEqual(Object.keys(byValue).sort(), [NO_VALUE, "qa", "staging"].sort());
  assert.equal(byValue.qa?.executions, 2, "cancelled, without results and out-of-period runs ignored");
  assert.equal(byValue.qa?.passRate, 1);
  assert.equal(byValue.staging?.passRate, 0.5);
  assert.equal(byValue.staging?.lastStatus, "FAILED");
  assert.equal(byValue.qa?.daily.length, 14);
  assert.equal(overview.comparison, undefined);
});

test("verdicts follow the spec order and the list is sorted by severity", () => {
  const executions = [
    // B = staging (newest first)
    run(1, { environment: "staging", tests: [
      result("regresses", "FAILED"), result("improves", "PASSED"), result("broken", "FAILED"),
      result("slow", "PASSED", 2_000), result("only b", "PASSED"), result("same", "PASSED"), result("wobbly", "PASSED"),
    ] }),
    run(2, { environment: "staging", tests: [result("wobbly", "FAILED"), result("slow", "PASSED", 2_100)] }),
    // A = qa
    run(3, { environment: "qa", tests: [
      result("regresses", "PASSED"), result("improves", "FAILED"), result("broken", "FAILED"),
      result("slow", "PASSED", 800), result("only a", "PASSED"), result("same", "PASSED"), result("wobbly", "PASSED"),
    ] }),
  ];

  const comparison = buildComparison(executions, options, { a: "qa", b: "staging" }).comparison;
  assert.ok(comparison);
  const verdicts = Object.fromEntries(comparison.tests.map((item) => [item.name, item.verdict]));
  assert.deepEqual(verdicts, {
    regresses: "REGRESSION", broken: "FAILING_BOTH", wobbly: "UNSTABLE", slow: "SLOWER",
    "only b": "ONLY_B", improves: "IMPROVED", "only a": "ONLY_A",
  });
  assert.deepEqual(comparison.tests.map((item) => item.verdict), ["REGRESSION", "FAILING_BOTH", "UNSTABLE", "SLOWER", "ONLY_B", "IMPROVED", "ONLY_A"]);
  assert.equal(comparison.counts.UNCHANGED, 1, "unchanged tests counted, not listed");
  assert.equal(comparison.tests.find((item) => item.name === "regresses")?.b?.lastFailureMessage, "Expected 1 but was 0 (regresses)");
  assert.equal(comparison.a.executions, 1);
  assert.equal(comparison.b.executions, 2);
  assert.equal(comparison.delta.passRate, 0, "every run of both sides has a failing test: 0 % - 0 %");
  assert.equal(comparison.delta.avgDurationMs, 0);
});

test("slower needs both 1.5x and 500 ms; comparing a value with itself is refused", () => {
  const executions = [
    run(1, { environment: "staging", tests: [result("quick", "PASSED", 300), result("heavy", "PASSED", 2_000)] }),
    run(2, { environment: "qa", tests: [result("quick", "PASSED", 100), result("heavy", "PASSED", 800)] }),
  ];
  const comparison = buildComparison(executions, options, { a: "qa", b: "staging", includeUnchanged: true }).comparison;
  assert.equal(comparison?.tests.find((item) => item.name === "quick")?.verdict, "UNCHANGED", "3x slower but only 200 ms");
  assert.equal(comparison?.tests.find((item) => item.name === "heavy")?.verdict, "SLOWER");
  assert.throws(() => buildComparison(executions, options, { a: "qa", b: "qa" }), ComparisonError);
});

test("branches: local runs without branch can be compared with CI branches", () => {
  const executions = [
    run(1, { branch: "feature/pay", tests: [result("pays", "FAILED")] }),
    run(2, { branch: "main", tests: [result("pays", "PASSED")] }),
    run(3, { tests: [result("pays", "PASSED")] }),
  ];
  const overview = buildComparison(executions, { ...options, dimension: "branch" }, { a: "main", b: "feature/pay" });
  assert.deepEqual(overview.values.map((item) => item.value).sort(), [NO_VALUE, "feature/pay", "main"].sort());
  assert.equal(overview.comparison?.tests[0]?.verdict, "REGRESSION");
  const local = buildComparison(executions, { ...options, dimension: "branch" }, { a: NO_VALUE, b: "feature/pay" });
  assert.equal(local.comparison?.tests[0]?.verdict, "REGRESSION");
});

test("test history: local and CI runs of one catalog test, stats, streak, flip rate and breakdowns", () => {
  // Oldest to newest: pass, fail, pass, fail, fail (spec example).
  const executions = [
    run(1, { branch: "main", environment: "staging", tests: [result("rejects empty cart", "FAILED", 900, "tests/cart.spec.ts:12", "cart.spec.ts")] }),
    run(2, { environment: "staging", tests: [result("rejects empty cart", "FAILED", 950, "tests/cart.spec.ts:12", "tests/cart.spec.ts")] }),
    run(3, { environment: "qa", tests: [result("rejects empty cart", "PASSED", 400, "tests/cart.spec.ts:12")] }),
    run(4, { environment: "staging", tests: [result("rejects empty cart", "FAILED", 1_000, "tests/cart.spec.ts:12")] }),
    run(5, { environment: "qa", tests: [result("rejects empty cart", "PASSED", 300, "tests/cart.spec.ts:12"), result("other", "PASSED")] }),
    run(6, { environment: "qa", status: "CANCELLED", tests: [result("rejects empty cart", "FAILED", 1, "tests/cart.spec.ts:12")] }),
  ];

  const history = buildTestHistory(executions, testKeyOf({ catalogTestId: "tests/cart.spec.ts:12", suite: "x", name: "y" }));
  assert.equal(history.entries.length, 5, "cancelled runs excluded; local and CI share the catalog identity");
  assert.equal(history.entries[0]?.trigger, "CI");
  assert.equal(history.entries[0]?.branch, "main");
  assert.deepEqual(history.stats.streak, { outcome: "FAIL", count: 2 });
  assert.equal(history.stats.flipRate, 0.75);
  assert.equal(history.stats.passRate, 0.4);
  assert.equal(history.stats.p95DurationMs, 1_000);
  assert.equal(history.stats.firstSeenAt, history.entries.at(-1)?.at);
  assert.deepEqual(history.byEnvironment.map((item) => [item.value, item.runs, item.passRate]), [["staging", 3, 0], ["qa", 2, 1]]);
  assert.deepEqual(history.byBranch.map((item) => item.value).sort(), [NO_VALUE, "main"].sort());
  assert.equal(history.failureGroups.length, 1, "same message, numbers normalised");
  assert.equal(history.failureGroups[0]?.count, 3);

  const unknown = buildTestHistory(executions, "n:nope\u001fnothing");
  assert.equal(unknown.entries.length, 0);
  assert.equal(unknown.stats.passRate, null);
  assert.equal(unknown.stats.streak, undefined);
});
