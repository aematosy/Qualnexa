import type {
  ExecutionJob,
  ExecutionTestResult,
} from "../execution/model.js";

import type {
  StoredExecution,
} from "../execution/execution-store.js";

import {
  localDay,
} from "./dashboard-analytics.js";

import {
  branchOf,
  environmentOf,
  NO_VALUE,
  outcomeOf,
  passRateOf,
} from "./test-history.js";

import {
  testKeyOf,
} from "./test-identity.js";

export type ComparisonDimension = "environment" | "branch";

export const COMPARISON_PERIODS = [7, 14, 30, 60] as const;

export type Verdict = "REGRESSION" | "FAILING_BOTH" | "UNSTABLE" | "SLOWER" | "ONLY_B" | "IMPROVED" | "ONLY_A" | "UNCHANGED";

/** Severity order of the list (spec order decides which verdict applies). */
export const VERDICT_ORDER: Verdict[] = ["REGRESSION", "FAILING_BOTH", "UNSTABLE", "SLOWER", "ONLY_B", "IMPROVED", "ONLY_A", "UNCHANGED"];

const FINISHED: ReadonlySet<ExecutionJob["status"]> = new Set(["PASSED", "FAILED", "ERROR", "TIMEOUT"]);
const DAY_MS = 86_400_000;
const SLOWER_RATIO = 1.5;
const SLOWER_MIN_MS = 500;

export interface ComparisonOptions {
  dimension: ComparisonDimension;
  days: number;
  tzOffsetMinutes: number;
  now: number;
}

export interface DimensionValue {
  value: string;
  executions: number;
  passRate: number | null;
  avgDurationMs: number | null;
  lastStatus: ExecutionJob["status"];
  lastAt: string;
  lastExecutionId: string;
  daily: Array<{ date: string; executions: number; passRate: number | null }>;
}

export interface SideKpis {
  value: string;
  executions: number;
  passRate: number | null;
  avgDurationMs: number | null;
  tests: number;
  lastExecutionId?: string | undefined;
  lastAt?: string | undefined;
}

export interface TestSide {
  lastStatus: ExecutionTestResult["status"];
  lastAt: string;
  lastExecutionId: string;
  runs: number;
  passRate: number | null;
  medianDurationMs: number | null;
  lastFailureMessage?: string | undefined;
}

export interface ComparedTest {
  testKey: string;
  projectId: string;
  projectName: string;
  name: string;
  suite: string;
  verdict: Verdict;
  a?: TestSide | undefined;
  b?: TestSide | undefined;
}

export interface Comparison {
  a: SideKpis;
  b: SideKpis;
  delta: { passRate: number | null; avgDurationMs: number | null };
  counts: Record<Verdict, number>;
  tests: ComparedTest[];
}

export interface ComparisonOverview {
  dimension: ComparisonDimension;
  period: { from: string; to: string; days: number };
  values: DimensionValue[];
  comparison?: Comparison | undefined;
}

export class ComparisonError extends Error {}

function valueOf(job: ExecutionJob, dimension: ComparisonDimension): string {
  return dimension === "environment" ? environmentOf(job) : branchOf(job);
}

function jobPassRate(executions: ExecutionJob[]): number | null {
  return executions.length === 0 ? null : executions.filter((job) => job.status === "PASSED").length / executions.length;
}

function average(values: number[]): number | null {
  return values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] as number : Math.round(((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2);
}

/** Much slower, and enough to notice. */
export function isSlower(before: number | null, now: number | null): boolean {
  return before !== null && now !== null && now >= before * SLOWER_RATIO && now - before >= SLOWER_MIN_MS;
}

function durationOf(job: ExecutionJob): number | undefined {
  return job.durationMs ?? job.result?.durationMs;
}

/** Finished (non-cancelled) executions inside the period, newest first. */
export function periodExecutions(executions: StoredExecution[], options: ComparisonOptions): StoredExecution[] {
  const to = localDay(options.now, options.tzOffsetMinutes);
  const start = Date.parse(`${to}T00:00:00.000Z`) + options.tzOffsetMinutes * 60_000 - (options.days - 1) * DAY_MS;
  return executions.filter(({ job, createdAt }) => FINISHED.has(job.status) && Date.parse(createdAt) >= start);
}

function dimensionValues(executions: StoredExecution[], options: ComparisonOptions): DimensionValue[] {
  const groups = new Map<string, StoredExecution[]>();
  for (const execution of executions) {
    const value = valueOf(execution.job, options.dimension);
    groups.set(value, [...(groups.get(value) ?? []), execution]);
  }

  const to = localDay(options.now, options.tzOffsetMinutes);
  const days = Array.from({ length: options.days }, (_, index) => localDay(Date.parse(`${to}T12:00:00.000Z`) - (options.days - 1 - index) * DAY_MS, 0));

  return [...groups.entries()].map(([value, items]) => {
    const jobs = items.map((item) => item.job);
    const latest = items[0] as StoredExecution;
    const byDay = new Map<string, ExecutionJob[]>();
    for (const { job, createdAt } of items) {
      const day = localDay(Date.parse(createdAt), options.tzOffsetMinutes);
      byDay.set(day, [...(byDay.get(day) ?? []), job]);
    }

    return {
      value,
      executions: jobs.length,
      passRate: jobPassRate(jobs),
      avgDurationMs: average(jobs.flatMap((job) => (durationOf(job) !== undefined ? [durationOf(job) as number] : []))),
      lastStatus: latest.job.status,
      lastAt: latest.job.finishedAt ?? latest.createdAt,
      lastExecutionId: latest.job.id,
      daily: days.map((date) => ({ date, executions: byDay.get(date)?.length ?? 0, passRate: jobPassRate(byDay.get(date) ?? []) })),
    };
  }).sort((left, right) => right.executions - left.executions || left.value.localeCompare(right.value));
}

interface Collected {
  projectId: string;
  projectName: string;
  name: string;
  suite: string;
  results: Array<{ status: ExecutionTestResult["status"]; at: string; executionId: string; durationMs?: number | undefined; message?: string | undefined }>;
}

/** Results of every test on one side, newest first. */
function collect(executions: StoredExecution[]): Map<string, Collected> {
  const tests = new Map<string, Collected>();

  for (const { job, createdAt } of executions) {
    for (const test of job.result?.tests ?? []) {
      const key = `${job.projectId}|${testKeyOf(test)}`;
      const entry = tests.get(key) ?? { projectId: job.projectId, projectName: job.projectName, name: test.name, suite: test.suite, results: [] };
      const failure = job.result?.failures.find((item) => item.testId === test.id);
      entry.results.push({
        status: test.status,
        at: job.finishedAt ?? createdAt,
        executionId: job.id,
        durationMs: test.durationMs,
        message: test.status === "FAILED" ? (failure?.message ?? test.failureMessage)?.split("\n")[0]?.slice(0, 300) : undefined,
      });
      tests.set(key, entry);
    }
  }

  return tests;
}

function side(collected: Collected | undefined): TestSide | undefined {
  // The last result that says something (a skip says nothing about the test).
  const meaningful = collected?.results.filter((result) => result.status !== "SKIPPED") ?? [];
  const last = meaningful[0] ?? collected?.results[0];
  if (!collected || !last) return undefined;

  return {
    lastStatus: last.status,
    lastAt: last.at,
    lastExecutionId: last.executionId,
    runs: collected.results.length,
    passRate: passRateOf(collected.results.map((result) => result.status)),
    medianDurationMs: median(collected.results.filter((result) => result.status === "PASSED" || result.status === "FLAKY").flatMap((result) => (result.durationMs !== undefined ? [result.durationMs] : []))),
    lastFailureMessage: collected.results.find((result) => result.status === "FAILED")?.message,
  };
}

function unstable(collected: Collected | undefined): boolean {
  const outcomes = new Set(collected?.results.map((result) => outcomeOf(result.status)).filter((outcome) => outcome !== "SKIP"));
  return outcomes.size > 1 || Boolean(collected?.results.some((result) => result.status === "FLAKY"));
}

/** First verdict that holds, in the order of the spec. */
export function verdictOf(a: Collected | undefined, b: Collected | undefined): Verdict {
  const left = side(a);
  const right = side(b);
  if (!left) return "ONLY_B";
  if (!right) return "ONLY_A";

  const passesA = left.lastStatus !== "FAILED" && left.lastStatus !== "SKIPPED";
  const passesB = right.lastStatus !== "FAILED" && right.lastStatus !== "SKIPPED";
  const failsA = left.lastStatus === "FAILED";
  const failsB = right.lastStatus === "FAILED";

  if (passesA && failsB) return "REGRESSION";
  if (failsA && passesB) return "IMPROVED";
  if (failsA && failsB) return "FAILING_BOTH";
  if (unstable(a) || unstable(b)) return "UNSTABLE";

  if (passesA && passesB && isSlower(left.medianDurationMs, right.medianDurationMs)) return "SLOWER";

  return "UNCHANGED";
}

function kpis(value: string, executions: StoredExecution[], tests: Map<string, Collected>): SideKpis {
  const jobs = executions.map((item) => item.job);
  return {
    value,
    executions: jobs.length,
    passRate: jobPassRate(jobs),
    avgDurationMs: average(jobs.flatMap((job) => (durationOf(job) !== undefined ? [durationOf(job) as number] : []))),
    tests: tests.size,
    lastExecutionId: executions[0]?.job.id,
    lastAt: executions[0] ? executions[0].job.finishedAt ?? executions[0].createdAt : undefined,
  };
}

/**
 * Quality by environment or branch over stored executions (newest first),
 * and, when `a` and `b` are given, the comparison of both with a verdict
 * per test. Cancelled and unfinished executions are ignored.
 */
export function buildComparison(
  executions: StoredExecution[],
  options: ComparisonOptions,
  pair?: { a: string; b: string; includeUnchanged?: boolean | undefined },
): ComparisonOverview {
  if (pair && pair.a === pair.b) throw new ComparisonError("A and B must be different values.");

  const inPeriod = periodExecutions(executions, options);
  const to = localDay(options.now, options.tzOffsetMinutes);
  const from = localDay(Date.parse(`${to}T12:00:00.000Z`) - (options.days - 1) * DAY_MS, 0);
  const overview: ComparisonOverview = { dimension: options.dimension, period: { from, to, days: options.days }, values: dimensionValues(inPeriod, options) };

  if (!pair) return overview;

  const sideA = inPeriod.filter(({ job }) => valueOf(job, options.dimension) === pair.a);
  const sideB = inPeriod.filter(({ job }) => valueOf(job, options.dimension) === pair.b);
  const testsA = collect(sideA);
  const testsB = collect(sideB);
  const counts = Object.fromEntries(VERDICT_ORDER.map((verdict) => [verdict, 0])) as Record<Verdict, number>;
  const tests: ComparedTest[] = [];

  for (const key of new Set([...testsA.keys(), ...testsB.keys()])) {
    const a = testsA.get(key);
    const b = testsB.get(key);
    const verdict = verdictOf(a, b);
    counts[verdict] += 1;
    if (verdict === "UNCHANGED" && !pair.includeUnchanged) continue;
    const any = (b ?? a) as Collected;
    tests.push({
      testKey: key.slice(key.indexOf("|") + 1),
      projectId: any.projectId,
      projectName: any.projectName,
      name: any.name,
      suite: any.suite,
      verdict,
      a: side(a),
      b: side(b),
    });
  }

  tests.sort((left, right) => VERDICT_ORDER.indexOf(left.verdict) - VERDICT_ORDER.indexOf(right.verdict) || left.name.localeCompare(right.name));

  const a = kpis(pair.a, sideA, testsA);
  const b = kpis(pair.b, sideB, testsB);

  overview.comparison = {
    a,
    b,
    delta: {
      passRate: a.passRate !== null && b.passRate !== null ? b.passRate - a.passRate : null,
      avgDurationMs: a.avgDurationMs !== null && b.avgDurationMs !== null ? b.avgDurationMs - a.avgDurationMs : null,
    },
    counts,
    tests,
  };

  return overview;
}

export { NO_VALUE };
