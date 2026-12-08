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
  buildReports,
  failureSignature,
} from "./reports-analytics.js";

const now = Date.parse("2026-12-06T12:00:00.000Z");
const options = { days: 7 as const, tzOffsetMinutes: 0, now };
let sequence = 0;

function run(createdAt: string, status: ExecutionJobStatus, projectId: string, tests: (ExecutionTestResult & { message?: string | undefined })[]): StoredExecution {
  sequence += 1;
  const failed = tests.filter((item) => item.status === "FAILED");
  const job: ExecutionJob = {
    id: `e${sequence}`, planId: "p", projectId, projectName: `Project ${projectId}`, frameworks: ["Karate"],
    status, lifecycleStatus: "COMPLETED", trigger: "MANUAL", finishedAt: createdAt, durationMs: 1000 * sequence,
    artifacts: [{ name: "karate_061226_1200.zip", relativePath: "x.zip", sizeBytes: 10 }],
    result: {
      total: tests.length, passed: tests.filter((item) => item.status === "PASSED").length, failed: failed.length,
      skipped: tests.filter((item) => item.status === "SKIPPED").length, flaky: 0, source: "junit-xml", tests,
      failures: failed.map((item) => ({ testId: item.id, testName: item.name, suite: item.suite, category: "ASSERTION", message: item.message ?? "boom" })),
    },
  };
  return { job, createdAt };
}

function result(name: string, status: ExecutionTestResult["status"], durationMs: number, message?: string): ExecutionTestResult & { message?: string | undefined } {
  return { id: `r:${name}`, name, suite: "s", status, durationMs, tags: [], catalogTestId: `${name}.feature:1`, message };
}

const executions = [
  run("2026-12-06T10:00:00.000Z", "FAILED", "a", [result("login", "FAILED", 900, "expected 200 but was 503 at /api/v1/users\n at x"), result("cart", "PASSED", 100)]),
  run("2026-12-05T10:00:00.000Z", "FAILED", "a", [result("login", "FAILED", 700, "expected 200 but was 500 at /api/v1/orders"), result("cart", "SKIPPED", 0)]),
  run("2026-12-04T10:00:00.000Z", "PASSED", "b", [result("login", "PASSED", 500)]),
  run("2026-11-20T10:00:00.000Z", "FAILED", "a", [result("old", "FAILED", 1)]),
];

test("failure signatures mask run-specific values", () => {
  assert.equal(failureSignature("expected 200 but was 503 at /api/v1/users\n at x"), "expected <n> but was <n> at <path>");
  assert.equal(failureSignature("element 'input[name=\"user\"]' not found"), "element <value> not found");
});

test("reports aggregate tests per day, clusters failures and ranks slow tests", () => {
  const report = buildReports(executions, [{ id: "a", name: "Project a" }], {}, options);

  assert.deepEqual([report.kpis.runs, report.kpis.failedRuns, report.kpis.testsExecuted, report.kpis.testsPassed, report.kpis.testsFailed, report.kpis.testsSkipped], [3, 2, 5, 2, 2, 1]);
  assert.equal(report.kpis.testPassRate, 0.5);
  assert.equal(report.daily.length, 7);
  assert.deepEqual(report.daily.at(-1), { date: "2026-12-06", runs: 1, testsPassed: 1, testsFailed: 1, testsSkipped: 0 });

  const [cluster] = report.failureClusters;
  assert.deepEqual([report.failureClusters.length, cluster?.occurrences, cluster?.testCount, cluster?.signature], [1, 2, 1, "expected <n> but was <n> at <path>"]);
  assert.equal(cluster?.lastExecutionId, executions[0]?.job.id);

  assert.deepEqual(report.slowestTests.map((item) => [item.name, item.avgDurationMs, item.maxDurationMs]), [["login", 800, 900], ["login", 500, 500], ["cart", 100, 100]]);
  assert.equal(report.kpis.unstableTests, 0);
  assert.deepEqual(report.frameworks, [{ framework: "Karate", runs: 3, testsExecuted: 5, testPassRate: 0.5 }]);
  assert.deepEqual(report.executions[0]?.artifacts, [{ index: 0, name: "karate_061226_1200.zip", sizeBytes: 10 }]);
});

test("project and status filters narrow everything", () => {
  const onlyB = buildReports(executions, [], { projectId: "b" }, options);
  assert.deepEqual([onlyB.kpis.runs, onlyB.failureClusters.length], [1, 0]);

  const failed = buildReports(executions, [], { statuses: ["FAILED"] }, options);
  assert.deepEqual(failed.executions.map((item) => item.status), ["FAILED", "FAILED"]);
});
