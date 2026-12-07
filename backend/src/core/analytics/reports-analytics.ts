import {
  projectTestKey,
  testKeyOf,
} from "./test-identity.js";

import type {
  ExecutionFailure,
  ExecutionJobStatus,
} from "../execution/model.js";

import type {
  StoredExecution,
} from "../execution/execution-store.js";

import {
  localDay,
  periodBounds,
  type DashboardOptions,
  type ExecutionBrief,
} from "./dashboard-analytics.js";

export interface ReportFilters {
  projectId?: string | undefined;
  statuses?: ExecutionJobStatus[] | undefined;
}

export interface ReportKpis {
  runs: number;
  failedRuns: number;
  testsExecuted: number;
  testsPassed: number;
  testsFailed: number;
  testsSkipped: number;
  /** Passed / (passed + failed); null without tests. */
  testPassRate: number | null;
  avgDurationMs: number | null;
  unstableTests: number;
}

export interface ReportDailyPoint {
  date: string;
  runs: number;
  testsPassed: number;
  testsFailed: number;
  testsSkipped: number;
}

export interface FailureCluster {
  key: string;
  /** First line of the message with run-specific values masked. */
  signature: string;
  sampleMessage: string;
  category: ExecutionFailure["category"];
  occurrences: number;
  testCount: number;
  tests: { name: string; projectName: string; catalogTestId?: string | undefined }[];
  projects: string[];
  lastSeenAt: string;
  lastExecutionId: string;
}

export interface SlowTest {
  key: string;
  /** Identity of the test within its project (for the test history). */
  testKey: string;
  projectId: string;
  name: string;
  projectName: string;
  catalogTestId?: string | undefined;
  runs: number;
  avgDurationMs: number;
  maxDurationMs: number;
  lastExecutionId: string;
}

export interface FrameworkSummary {
  framework: string;
  runs: number;
  testsExecuted: number;
  testPassRate: number | null;
}

export interface ReportExecution extends ExecutionBrief {
  frameworks: string[];
  artifacts: { index: number; name: string; sizeBytes: number }[];
  testPassRate: number | null;
}

export interface ReportsOverview {
  generatedAt: string;
  period: { days: number; from: string; to: string };
  filters: ReportFilters;
  projects: { id: string; name: string }[];
  kpis: ReportKpis;
  daily: ReportDailyPoint[];
  failureClusters: FailureCluster[];
  slowestTests: SlowTest[];
  frameworks: FrameworkSummary[];
  executions: ReportExecution[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function ratio(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

/**
 * Groups failures that share a cause: the first line of the message with
 * numbers, ids, quoted values and paths masked, so the same assertion on
 * different data counts as one cluster.
 */
export function failureSignature(message: string): string {
  const first = (message.split("\n").find((line) => line.trim() !== "") ?? message).trim();

  return first
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/(['"`])(?:(?!\1).){0,200}\1/g, "<value>")
    .replace(/(?:[A-Za-z]:)?(?:\/[\w.@-]+){2,}/g, "<path>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<n>")
    .replace(/\b\d+(?:\.\d+)?\b/g, "<n>")
    .replace(/\s+/g, " ")
    .slice(0, 180);
}

function testKey(projectId: string, test: { catalogTestId?: string | undefined; suite: string; name: string }): string {
  return projectTestKey(projectId, test);
}

/**
 * Report analytics over stored executions created in the period, after the
 * project and status filters. `executions` must be newest first.
 */
export function buildReports(
  executions: StoredExecution[],
  projects: { id: string; name: string }[],
  filters: ReportFilters,
  options: DashboardOptions,
): ReportsOverview {

  const bounds = periodBounds(options);

  const inPeriod = executions.filter(
    (item) =>
      Date.parse(item.createdAt) >= bounds.start &&
      (!filters.projectId || item.job.projectId === filters.projectId) &&
      (!filters.statuses || filters.statuses.length === 0 || filters.statuses.includes(item.job.status)),
  );

  // Daily series, every day of the period present.
  const daily = new Map<string, ReportDailyPoint>();
  const first = Date.parse(`${bounds.from}T00:00:00.000Z`);
  for (let index = 0; index < options.days; index += 1) {
    const date = new Date(first + index * DAY_MS).toISOString().slice(0, 10);
    daily.set(date, { date, runs: 0, testsPassed: 0, testsFailed: 0, testsSkipped: 0 });
  }

  const clusters = new Map<string, FailureCluster & { testKeys: Set<string> }>();
  const timings = new Map<string, SlowTest & { total: number }>();
  const outcomes = new Map<string, { passes: number; failures: number; flaky: number }>();
  const frameworks = new Map<string, { runs: number; tests: number; passed: number; failed: number }>();
  let durationSum = 0;
  let durationCount = 0;

  for (const { job, createdAt } of inPeriod) {
    const result = job.result;
    const point = daily.get(localDay(Date.parse(createdAt), options.tzOffsetMinutes));

    if (point) {
      point.runs += 1;
      point.testsPassed += result?.passed ?? 0;
      point.testsFailed += result?.failed ?? 0;
      point.testsSkipped += result?.skipped ?? 0;
    }

    if (job.durationMs !== undefined && job.status !== "QUEUED" && job.status !== "RUNNING") {
      durationSum += job.durationMs;
      durationCount += 1;
    }

    for (const framework of job.frameworks.length > 0 ? job.frameworks : ["Custom"]) {
      const summary = frameworks.get(framework) ?? { runs: 0, tests: 0, passed: 0, failed: 0 };
      summary.runs += 1;
      summary.tests += result?.total ?? 0;
      summary.passed += result?.passed ?? 0;
      summary.failed += result?.failed ?? 0;
      frameworks.set(framework, summary);
    }

    for (const test of result?.tests ?? []) {
      const key = testKey(job.projectId, test);
      const outcome = outcomes.get(key) ?? { passes: 0, failures: 0, flaky: 0 };
      if (test.status === "PASSED") outcome.passes += 1;
      if (test.status === "FAILED") outcome.failures += 1;
      if (test.status === "FLAKY") outcome.flaky += 1;
      outcomes.set(key, outcome);

      if (test.durationMs !== undefined && test.status !== "SKIPPED") {
        const timing = timings.get(key) ?? {
          key, testKey: testKeyOf(test), projectId: job.projectId, name: test.name, projectName: job.projectName, catalogTestId: test.catalogTestId,
          runs: 0, avgDurationMs: 0, maxDurationMs: 0, total: 0, lastExecutionId: job.id,
        };
        timing.runs += 1;
        timing.total += test.durationMs;
        timing.maxDurationMs = Math.max(timing.maxDurationMs, test.durationMs);
        timings.set(key, timing);
      }
    }

    for (const failure of result?.failures ?? []) {
      const signature = failureSignature(failure.message);
      const clusterKey = `${failure.category}|${signature}`;
      const test = result?.tests.find((item) => item.id === failure.testId);
      const cluster = clusters.get(clusterKey) ?? {
        key: clusterKey, signature, sampleMessage: failure.message.split("\n")[0]?.slice(0, 300) ?? "",
        category: failure.category, occurrences: 0, testCount: 0, tests: [], projects: [],
        lastSeenAt: job.finishedAt ?? createdAt, lastExecutionId: job.id, testKeys: new Set<string>(),
      };

      cluster.occurrences += 1;
      const key = test ? testKey(job.projectId, test) : `${job.projectId}|${failure.suite}|${failure.testName}`;

      if (!cluster.testKeys.has(key)) {
        cluster.testKeys.add(key);
        if (cluster.tests.length < 5) {
          cluster.tests.push({ name: failure.testName, projectName: job.projectName, catalogTestId: test?.catalogTestId });
        }
      }

      if (!cluster.projects.includes(job.projectName)) cluster.projects.push(job.projectName);
      clusters.set(clusterKey, cluster);
    }
  }

  const testsPassed = inPeriod.reduce((sum, item) => sum + (item.job.result?.passed ?? 0), 0);
  const testsFailed = inPeriod.reduce((sum, item) => sum + (item.job.result?.failed ?? 0), 0);

  return {
    generatedAt: new Date(options.now).toISOString(),
    period: { days: options.days, from: bounds.from, to: bounds.to },
    filters,
    projects,
    kpis: {
      runs: inPeriod.length,
      failedRuns: inPeriod.filter((item) => item.job.status === "FAILED").length,
      testsExecuted: inPeriod.reduce((sum, item) => sum + (item.job.result?.total ?? 0), 0),
      testsPassed,
      testsFailed,
      testsSkipped: inPeriod.reduce((sum, item) => sum + (item.job.result?.skipped ?? 0), 0),
      testPassRate: ratio(testsPassed, testsPassed + testsFailed),
      avgDurationMs: durationCount === 0 ? null : Math.round(durationSum / durationCount),
      unstableTests: [...outcomes.values()].filter((outcome) => outcome.flaky > 0 || (outcome.passes > 0 && outcome.failures > 0)).length,
    },
    daily: [...daily.values()],
    failureClusters: [...clusters.values()]
      .map(({ testKeys, ...cluster }) => ({ ...cluster, testCount: testKeys.size }))
      .sort((left, right) => right.occurrences - left.occurrences || right.lastSeenAt.localeCompare(left.lastSeenAt))
      .slice(0, 10),
    slowestTests: [...timings.values()]
      .map(({ total, ...timing }) => ({ ...timing, avgDurationMs: Math.round(total / timing.runs) }))
      .sort((left, right) => right.avgDurationMs - left.avgDurationMs)
      .slice(0, 8),
    frameworks: [...frameworks.entries()]
      .map(([framework, summary]) => ({
        framework,
        runs: summary.runs,
        testsExecuted: summary.tests,
        testPassRate: ratio(summary.passed, summary.passed + summary.failed),
      }))
      .sort((left, right) => right.runs - left.runs),
    executions: inPeriod.slice(0, 200).map(({ job, createdAt }) => ({
      id: job.id,
      projectId: job.projectId,
      projectName: job.projectName,
      status: job.status,
      trigger: job.trigger,
      selection: job.selection,
      environment: job.environment,
      createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      durationMs: job.durationMs,
      plannedTestCount: job.plannedTestCount,
      tests: job.result
        ? { total: job.result.total, passed: job.result.passed, failed: job.result.failed, skipped: job.result.skipped }
        : undefined,
      error: job.error,
      frameworks: job.frameworks,
      artifacts: job.artifacts.map((artifact, index) => ({ index, name: artifact.name, sizeBytes: artifact.sizeBytes })),
      testPassRate: job.result ? ratio(job.result.passed, job.result.passed + job.result.failed) : null,
    })),
  };
}
