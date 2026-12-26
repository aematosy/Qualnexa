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

import type {
  ProjectManifest,
} from "../project/model.js";

import {
  buildDashboard,
  localDay,
  periodBounds,
} from "./dashboard-analytics.js";

// 2026-12-06 10:00 in Madrid (UTC+1 → getTimezoneOffset() = -60).
const now = Date.parse("2026-12-06T09:00:00.000Z");
const madrid = -60;

function project(id: string, testCount = 3): ProjectManifest {
  return {
    id,
    name: `Project ${id}`,
    source: { type: "LOCAL_PATH", location: `/p/${id}` },
    runtimes: [],
    buildTools: [],
    frameworks: [{ id: "pytest", displayName: "Pytest", capabilities: [], vocabulary: { container: "File", test: "Test", label: "Marker" }, selectors: [] }],
    testCatalog: { containers: [{ id: "c", frameworkId: "pytest", name: "c", path: "c", vocabulary: { container: "File", test: "Test", label: "Marker" }, labels: [], tests: [] }], labels: ["@smoke", `@${id}`], selectors: [], testCount },
    environments: [],
    executionProfiles: [],
    inspectionStatus: "INSPECTED",
  };
}

function testResult(name: string, status: ExecutionTestResult["status"], catalogTestId?: string): ExecutionTestResult {
  return { id: `r:${name}`, name, suite: "suite", status, tags: [], catalogTestId };
}

let sequence = 0;

function execution(
  createdAt: string,
  status: ExecutionJobStatus,
  options: { projectId?: string; durationMs?: number; tests?: ExecutionTestResult[] } = {},
): StoredExecution {
  sequence += 1;
  const tests = options.tests ?? [];
  const failed = tests.filter((item) => item.status === "FAILED");

  const job: ExecutionJob = {
    id: `e${sequence}`,
    planId: "plan",
    projectId: options.projectId ?? "a",
    projectName: `Project ${options.projectId ?? "a"}`,
    frameworks: ["pytest"],
    status,
    lifecycleStatus: "COMPLETED",
    trigger: "MANUAL",
    finishedAt: createdAt,
    durationMs: options.durationMs,
    artifacts: [],
    result: tests.length > 0
      ? {
          total: tests.length,
          passed: tests.filter((item) => item.status === "PASSED").length,
          failed: failed.length,
          skipped: 0,
          flaky: 0,
          source: "junit-xml",
          tests,
          failures: failed.map((item) => ({ testId: item.id, testName: item.name, suite: item.suite, category: "ASSERTION", message: `boom ${createdAt}` })),
        }
      : undefined,
  };

  return { job, createdAt };
}

function newestFirst(items: StoredExecution[]): StoredExecution[] {
  return [...items].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

test("local days and period bounds follow the client's time zone", () => {
  // 23:30 UTC on the 5th is already the 6th in Madrid.
  assert.equal(localDay(Date.parse("2026-12-05T23:30:00.000Z"), madrid), "2026-12-06");

  const bounds = periodBounds({ days: 7, tzOffsetMinutes: madrid, now });
  assert.equal(bounds.from, "2026-11-30");
  assert.equal(bounds.to, "2026-12-06");
  assert.equal(new Date(bounds.start).toISOString(), "2026-11-29T23:00:00.000Z");
  assert.equal(new Date(bounds.previousStart).toISOString(), "2026-11-22T23:00:00.000Z");
});

test("period KPIs, rates over finished executions and comparison with the previous period", () => {
  const executions = newestFirst([
    execution("2026-12-01T10:00:00.000Z", "PASSED", { durationMs: 1000, tests: [testResult("t1", "PASSED")] }),
    execution("2026-12-02T10:00:00.000Z", "PASSED", { durationMs: 3000 }),
    execution("2026-12-03T10:00:00.000Z", "PASSED", { durationMs: 2000 }),
    execution("2026-12-04T10:00:00.000Z", "FAILED", { durationMs: 2000, tests: [testResult("t1", "FAILED"), testResult("t2", "PASSED")] }),
    execution("2026-12-05T10:00:00.000Z", "ERROR", { durationMs: 2000 }),
    execution("2026-12-05T11:00:00.000Z", "CANCELLED"),
    execution("2026-11-25T10:00:00.000Z", "FAILED"),
  ]);

  const dashboard = buildDashboard({ executions, latestPerProject: [], active: [], projects: [] }, { days: 7, tzOffsetMinutes: madrid, now });

  assert.equal(dashboard.kpis.executions, 6);
  assert.equal(dashboard.kpis.finished, 5);
  assert.equal(dashboard.kpis.cancelled, 1);
  assert.equal(dashboard.kpis.passRate, 0.6);
  assert.equal(dashboard.kpis.failureRate, 0.2);
  assert.equal(dashboard.kpis.errorRate, 0.2);
  assert.equal(dashboard.kpis.avgDurationMs, 2000);
  assert.deepEqual([dashboard.kpis.testsExecuted, dashboard.kpis.testsPassed, dashboard.kpis.testsFailed], [3, 2, 1]);
  assert.equal(dashboard.kpis.testPassRate, 2 / 3);
  const dec5 = dashboard.daily.find((point) => point.date === "2026-12-05");
  assert.deepEqual([dec5?.executions, dec5?.errors, dec5?.cancelled, dec5?.avgDurationMs], [2, 1, 1, 2000]);
  assert.equal(dashboard.daily.find((point) => point.date === "2026-11-30")?.avgDurationMs, null);
  assert.deepEqual([dashboard.previous.executions, dashboard.previous.passRate, dashboard.previous.failureRate], [1, 0, 1]);
});

test("runs without results are counted apart and never move the rates", () => {
  const executions = newestFirst([
    execution("2026-12-04T10:00:00.000Z", "PASSED", { durationMs: 1000 }),
    execution("2026-12-04T11:00:00.000Z", "FAILED", { durationMs: 1000 }),
    execution("2026-12-04T12:00:00.000Z", "NO_RESULTS", { durationMs: 9000 }),
  ]);

  const { kpis, daily } = buildDashboard({ executions, latestPerProject: [], active: [], projects: [] }, { days: 7, tzOffsetMinutes: madrid, now });

  assert.deepEqual([kpis.executions, kpis.finished, kpis.passed, kpis.noResults], [3, 2, 1, 1]);
  assert.deepEqual([kpis.passRate, kpis.failureRate, kpis.errorRate, kpis.avgDurationMs], [0.5, 0.5, 0, 1000]);
  assert.equal(daily.find((point) => point.date === "2026-12-04")?.noResults, 1);
});

test("an empty period has null rates and a full daily series of zeros", () => {
  const dashboard = buildDashboard(
    { executions: [execution("2026-12-06T08:00:00.000Z", "PASSED")], latestPerProject: [], active: [], projects: [] },
    { days: 14, tzOffsetMinutes: madrid, now },
  );

  assert.equal(dashboard.daily.length, 14);
  assert.equal(dashboard.daily.at(-1)?.date, "2026-12-06");
  assert.equal(dashboard.daily.filter((point) => point.executions === 0).length, 13);

  const empty = buildDashboard({ executions: [], latestPerProject: [], active: [], projects: [] }, { days: 7, tzOffsetMinutes: madrid, now });
  assert.deepEqual(
    [empty.kpis.passRate, empty.kpis.failureRate, empty.kpis.errorRate, empty.kpis.testPassRate, empty.kpis.avgDurationMs],
    [null, null, null, null, null],
  );
});

test("project health includes projects that never ran", () => {
  const executions = newestFirst([
    execution("2026-12-04T10:00:00.000Z", "PASSED", { projectId: "a" }),
    execution("2026-12-05T10:00:00.000Z", "FAILED", { projectId: "a" }),
  ]);

  const dashboard = buildDashboard(
    { executions, latestPerProject: [executions[0] as StoredExecution], active: [], projects: [project("a"), project("b", 5)] },
    { days: 7, tzOffsetMinutes: madrid, now },
  );

  const [a, b] = dashboard.projects;
  assert.deepEqual([a?.projectId, a?.executions, a?.passRate, a?.recentStatuses, a?.lastExecution?.status], ["a", 2, 0.5, ["PASSED", "FAILED"], "FAILED"]);
  assert.deepEqual([b?.projectId, b?.executions, b?.passRate, b?.catalogTests, b?.lastExecution], ["b", 0, null, 5, undefined]);
  assert.deepEqual(dashboard.catalog, { projects: 2, containers: 2, tests: 8, labels: 3, testsExercised: 0 });
});

test("failing and flaky tests are grouped by catalog test", () => {
  const executions = newestFirst([
    execution("2026-12-02T10:00:00.000Z", "FAILED", { tests: [testResult("adds", "FAILED", "cart.spec.ts:7"), testResult("old name", "PASSED", "checkout.spec.ts:4")] }),
    execution("2026-12-03T10:00:00.000Z", "FAILED", { tests: [testResult("adds", "FAILED", "cart.spec.ts:7"), testResult("ship", "FAILED", "checkout.spec.ts:4")] }),
    execution("2026-12-04T10:00:00.000Z", "FAILED", { tests: [testResult("adds", "FAILED", "cart.spec.ts:7")] }),
  ]);

  const dashboard = buildDashboard({ executions, latestPerProject: [], active: [], projects: [] }, { days: 7, tzOffsetMinutes: madrid, now });

  const [top, second] = dashboard.failingTests;
  assert.deepEqual([top?.catalogTestId, top?.failures, top?.runs, top?.lastFailedAt, top?.lastFailureMessage], [
    "cart.spec.ts:7", 3, 3, "2026-12-04T10:00:00.000Z", "boom 2026-12-04T10:00:00.000Z",
  ]);
  assert.equal(top?.lastFailureCategory, "ASSERTION");
  assert.deepEqual([second?.catalogTestId, second?.failures, second?.passes], ["checkout.spec.ts:4", 1, 1]);

  assert.deepEqual(dashboard.flakyTests.map((insight) => insight.catalogTestId), ["checkout.spec.ts:4"]);
  assert.deepEqual(dashboard.failureCategories, [{ category: "ASSERTION", count: 4 }]);
  assert.equal(dashboard.recent.length, 3);
  // Linked tests of projects that are no longer registered do not count.
  assert.equal(dashboard.catalog.testsExercised, 0);
  const withProject = buildDashboard({ executions, latestPerProject: [], active: [], projects: [project("a")] }, { days: 7, tzOffsetMinutes: madrid, now });
  assert.equal(withProject.catalog.testsExercised, 2);
  assert.equal(dashboard.recent[0]?.createdAt, "2026-12-04T10:00:00.000Z");
});
