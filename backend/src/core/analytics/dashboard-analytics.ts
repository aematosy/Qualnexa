import {
  projectTestKey,
  testKeyOf,
} from "./test-identity.js";

import type {
  ExecutionFailure,
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionSelection,
  ExecutionTrigger,
} from "../execution/model.js";

import type {
  StoredExecution,
} from "../execution/execution-store.js";

import type {
  ProjectManifest,
} from "../project/model.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export const DASHBOARD_PERIODS = [7, 14, 30] as const;

export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export interface DashboardOptions {
  days: DashboardPeriod;
  /** The client's `Date.getTimezoneOffset()`: minutes to add to local time to get UTC. */
  tzOffsetMinutes: number;
  now: number;
}

/** Rates are `null` when there is nothing to divide by: no invented 0 %. */
export interface PeriodKpis {
  executions: number;
  /** Terminal with a verdict (not cancelled nor without results): the base of every execution rate. */
  finished: number;
  passed: number;
  failed: number;
  /** ERROR + TIMEOUT: the execution could not complete for a technical reason. */
  errors: number;
  cancelled: number;
  noResults: number;
  passRate: number | null;
  failureRate: number | null;
  errorRate: number | null;
  testsExecuted: number;
  testsPassed: number;
  testsFailed: number;
  testPassRate: number | null;
  avgDurationMs: number | null;
}

export interface DailyPoint {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  executions: number;
  passed: number;
  failed: number;
  errors: number;
  cancelled: number;
  noResults: number;
  testsPassed: number;
  testsFailed: number;
  /** Average duration of the day's finished executions, null without any. */
  avgDurationMs: number | null;
}

export interface ExecutionBrief {
  id: string;
  projectId: string;
  projectName: string;
  status: ExecutionJobStatus;
  trigger: ExecutionTrigger;
  selection?: ExecutionSelection | undefined;
  environment?: string | undefined;
  createdAt: string;
  startedAt?: string | undefined;
  finishedAt?: string | undefined;
  durationMs?: number | undefined;
  plannedTestCount?: number | undefined;
  tests?: { total: number; passed: number; failed: number; skipped: number } | undefined;
  error?: string | undefined;
}

export interface ProjectHealth {
  projectId: string;
  projectName: string;
  frameworks: string[];
  catalogTests: number;
  executions: number;
  passRate: number | null;
  previousPassRate: number | null;
  avgDurationMs: number | null;
  /** Statuses of the period's executions, oldest first (at most 12). */
  recentStatuses: ExecutionJobStatus[];
  lastExecution?: ExecutionBrief | undefined;
  /** Tests that passed and failed in the period: how many, and the ones that change the most. */
  unstable: { total: number; tests: TestInsight[] };
}

export interface TestInsight {
  key: string;
  /** Identity of the test within its project (for the test history). */
  testKey: string;
  projectId: string;
  projectName: string;
  catalogTestId?: string | undefined;
  name: string;
  suite: string;
  runs: number;
  passes: number;
  failures: number;
  flakyMarks: number;
  lastFailedAt?: string | undefined;
  lastFailureMessage?: string | undefined;
  lastFailureCategory?: ExecutionFailure["category"] | undefined;
  lastExecutionId: string;
}

export interface DashboardOverview {
  generatedAt: string;
  period: {
    days: DashboardPeriod;
    tzOffsetMinutes: number;
    /** First and last local day of the period. */
    from: string;
    to: string;
  };
  kpis: PeriodKpis;
  previous: PeriodKpis;
  daily: DailyPoint[];
  active: ExecutionBrief[];
  projects: ProjectHealth[];
  failingTests: TestInsight[];
  flakyTests: TestInsight[];
  failureCategories: { category: ExecutionFailure["category"]; count: number }[];
  recent: ExecutionBrief[];
  catalog: {
    projects: number;
    containers: number;
    tests: number;
    labels: number;
    /** Distinct catalog tests with at least one linked result in the period. */
    testsExercised: number;
  };
}

const MAX_FLAKY = 6;

const TERMINAL_FINISHED: ReadonlySet<ExecutionJobStatus> =
  new Set(["PASSED", "FAILED", "ERROR", "TIMEOUT"]);

function isError(status: ExecutionJobStatus): boolean {
  return status === "ERROR" || status === "TIMEOUT";
}

function ratio(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

function average(values: number[]): number | null {
  return values.length === 0
    ? null
    : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/** Local calendar day of an instant for a client `tzOffsetMinutes`. */
export function localDay(instant: number, tzOffsetMinutes: number): string {
  return new Date(instant - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** UTC instant of local midnight of `day`. */
function localMidnight(day: string, tzOffsetMinutes: number): number {
  return Date.parse(`${day}T00:00:00.000Z`) + tzOffsetMinutes * 60_000;
}

/** Start instants of the current period and the previous one, for the store query. */
export function periodBounds(options: DashboardOptions): { start: number; previousStart: number; from: string; to: string } {
  const to = localDay(options.now, options.tzOffsetMinutes);
  const todayStart = localMidnight(to, options.tzOffsetMinutes);
  const start = todayStart - (options.days - 1) * DAY_MS;

  return {
    start,
    previousStart: start - options.days * DAY_MS,
    from: localDay(start, options.tzOffsetMinutes),
    to,
  };
}

function kpisOf(executions: StoredExecution[]): PeriodKpis {
  const jobs = executions.map((item) => item.job);
  const finished = jobs.filter((job) => TERMINAL_FINISHED.has(job.status));
  const passed = finished.filter((job) => job.status === "PASSED").length;
  const failed = finished.filter((job) => job.status === "FAILED").length;
  const errors = finished.filter((job) => isError(job.status)).length;

  const results = jobs.flatMap((job) => (job.result ? [job.result] : []));
  const testsExecuted = results.reduce((sum, result) => sum + result.total, 0);
  const testsPassed = results.reduce((sum, result) => sum + result.passed, 0);
  const testsFailed = results.reduce((sum, result) => sum + result.failed, 0);

  return {
    executions: jobs.length,
    finished: finished.length,
    passed,
    failed,
    errors,
    cancelled: jobs.filter((job) => job.status === "CANCELLED").length,
    noResults: jobs.filter((job) => job.status === "NO_RESULTS").length,
    passRate: ratio(passed, finished.length),
    failureRate: ratio(failed, finished.length),
    errorRate: ratio(errors, finished.length),
    testsExecuted,
    testsPassed,
    testsFailed,
    testPassRate: ratio(testsPassed, testsPassed + testsFailed),
    avgDurationMs: average(
      finished.flatMap((job) => (job.durationMs !== undefined ? [job.durationMs] : [])),
    ),
  };
}

function brief(job: ExecutionJob, createdAt: string): ExecutionBrief {
  return {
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
      ? {
          total: job.result.total,
          passed: job.result.passed,
          failed: job.result.failed,
          skipped: job.result.skipped,
        }
      : undefined,
    error: job.error,
  };
}

function dailySeries(
  executions: StoredExecution[],
  from: string,
  days: number,
  tzOffsetMinutes: number,
): DailyPoint[] {

  const points = new Map<string, DailyPoint>();
  const durations = new Map<string, number[]>();
  const first = Date.parse(`${from}T00:00:00.000Z`);

  for (let index = 0; index < days; index += 1) {
    const date = new Date(first + index * DAY_MS).toISOString().slice(0, 10);
    points.set(date, { date, executions: 0, passed: 0, failed: 0, errors: 0, cancelled: 0, noResults: 0, testsPassed: 0, testsFailed: 0, avgDurationMs: null });
  }

  for (const { job, createdAt } of executions) {
    const point = points.get(localDay(Date.parse(createdAt), tzOffsetMinutes));

    if (!point) {
      continue;
    }

    point.executions += 1;

    if (job.status === "PASSED") point.passed += 1;
    else if (job.status === "FAILED") point.failed += 1;
    else if (isError(job.status)) point.errors += 1;
    else if (job.status === "CANCELLED") point.cancelled += 1;
    else if (job.status === "NO_RESULTS") point.noResults += 1;

    point.testsPassed += job.result?.passed ?? 0;
    point.testsFailed += job.result?.failed ?? 0;

    if (TERMINAL_FINISHED.has(job.status) && job.durationMs !== undefined) {
      durations.set(point.date, [...(durations.get(point.date) ?? []), job.durationMs]);
    }
  }

  for (const point of points.values()) {
    point.avgDurationMs = average(durations.get(point.date) ?? []);
  }

  return [...points.values()];
}

function projectHealth(
  projects: ProjectManifest[],
  current: StoredExecution[],
  previous: StoredExecution[],
  latest: StoredExecution[],
  flaky: TestInsight[],
): ProjectHealth[] {

  const latestByProject = new Map(latest.map((item) => [item.job.projectId, item]));

  return projects
    .map((project) => {
      const own = current.filter((item) => item.job.projectId === project.id);
      const ownPrevious = previous.filter((item) => item.job.projectId === project.id);
      const kpis = kpisOf(own);
      const last = latestByProject.get(project.id);
      const unstable = flaky.filter((test) => test.projectId === project.id);

      return {
        projectId: project.id,
        projectName: project.name,
        frameworks: project.frameworks.map((framework) => framework.displayName),
        catalogTests: project.testCatalog.testCount,
        executions: own.length,
        passRate: kpis.passRate,
        previousPassRate: kpisOf(ownPrevious).passRate,
        avgDurationMs: kpis.avgDurationMs,
        recentStatuses: own
          .slice(0, 12)
          .map((item) => item.job.status)
          .reverse(),
        lastExecution: last ? brief(last.job, last.createdAt) : undefined,
        unstable: { total: unstable.length, tests: unstable.slice(0, MAX_FLAKY) },
      };
    })
    .sort(
      (left, right) =>
        right.executions - left.executions ||
        (right.lastExecution?.createdAt ?? "").localeCompare(left.lastExecution?.createdAt ?? "") ||
        left.projectName.localeCompare(right.projectName),
    );
}

/** Per-test aggregation over the period, newest executions first. */
function testInsights(executions: StoredExecution[]): TestInsight[] {
  const insights = new Map<string, TestInsight>();

  for (const { job, createdAt } of executions) {
    for (const test of job.result?.tests ?? []) {
      const key = projectTestKey(job.projectId, test);

      const insight =
        insights.get(key) ??
        {
          key,
          testKey: testKeyOf(test),
          projectId: job.projectId,
          projectName: job.projectName,
          catalogTestId: test.catalogTestId,
          name: test.name,
          suite: test.suite,
          runs: 0,
          passes: 0,
          failures: 0,
          flakyMarks: 0,
          lastExecutionId: job.id,
        };

      insight.runs += 1;

      if (test.status === "PASSED") insight.passes += 1;
      if (test.status === "FLAKY") insight.flakyMarks += 1;

      if (test.status === "FAILED") {
        insight.failures += 1;

        // Executions come newest first: the first failure seen is the last one.
        if (!insight.lastFailedAt) {
          const failure = job.result?.failures.find((item) => item.testId === test.id);
          insight.lastFailedAt = job.finishedAt ?? createdAt;
          insight.lastFailureMessage = failure?.message ?? test.failureMessage;
          insight.lastFailureCategory = failure?.category;
          insight.lastExecutionId = job.id;
        }
      }

      insights.set(key, insight);
    }
  }

  return [...insights.values()];
}

function failureCategories(executions: StoredExecution[]): DashboardOverview["failureCategories"] {
  const counts = new Map<ExecutionFailure["category"], number>();

  for (const { job } of executions) {
    for (const failure of job.result?.failures ?? []) {
      counts.set(failure.category, (counts.get(failure.category) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => right.count - left.count || left.category.localeCompare(right.category));
}

/**
 * Builds the dashboard from stored executions only. `executions` must hold
 * at least the current and previous periods (see periodBounds), newest first.
 */
export function buildDashboard(
  input: {
    executions: StoredExecution[];
    latestPerProject: StoredExecution[];
    active: ExecutionJob[];
    projects: ProjectManifest[];
  },
  options: DashboardOptions,
): DashboardOverview {

  const bounds = periodBounds(options);
  const createdAt = (item: StoredExecution) => Date.parse(item.createdAt);

  const current = input.executions.filter((item) => createdAt(item) >= bounds.start);
  const previous = input.executions.filter(
    (item) => createdAt(item) >= bounds.previousStart && createdAt(item) < bounds.start,
  );

  const insights = testInsights(current);
  const flaky = insights
    .filter((insight) => insight.flakyMarks > 0 || (insight.passes > 0 && insight.failures > 0))
    .sort(
      (left, right) =>
        Math.min(right.passes, right.failures) + right.flakyMarks -
          (Math.min(left.passes, left.failures) + left.flakyMarks) ||
        right.runs - left.runs,
    );
  const createdAtById = new Map(input.executions.map((item) => [item.job.id, item.createdAt]));

  return {
    generatedAt: new Date(options.now).toISOString(),
    period: {
      days: options.days,
      tzOffsetMinutes: options.tzOffsetMinutes,
      from: bounds.from,
      to: bounds.to,
    },
    kpis: kpisOf(current),
    previous: kpisOf(previous),
    daily: dailySeries(current, bounds.from, options.days, options.tzOffsetMinutes),
    active: input.active
      .map((job) => brief(job, createdAtById.get(job.id) ?? job.startedAt ?? new Date(options.now).toISOString()))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
    projects: projectHealth(input.projects, current, previous, input.latestPerProject, flaky),
    failingTests: insights
      .filter((insight) => insight.failures > 0)
      .sort(
        (left, right) =>
          right.failures - left.failures ||
          (right.lastFailedAt ?? "").localeCompare(left.lastFailedAt ?? ""),
      )
      .slice(0, 8),
    flakyTests: flaky.slice(0, MAX_FLAKY),
    failureCategories: failureCategories(current),
    recent: current
      .slice(0, 8)
      .map((item) => brief(item.job, item.createdAt)),
    catalog: {
      projects: input.projects.length,
      containers: input.projects.reduce((sum, project) => sum + project.testCatalog.containers.length, 0),
      tests: input.projects.reduce((sum, project) => sum + project.testCatalog.testCount, 0),
      labels: new Set(input.projects.flatMap((project) => project.testCatalog.labels)).size,
      testsExercised: insights.filter(
        (insight) =>
          insight.catalogTestId !== undefined &&
          input.projects.some((project) => project.id === insight.projectId),
      ).length,
    },
  };
}
