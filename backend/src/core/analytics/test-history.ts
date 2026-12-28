import type {
  CiProvider,
  ExecutionFailure,
  ExecutionJob,
  ExecutionTestResult,
} from "../execution/model.js";

import type {
  StoredExecution,
} from "../execution/execution-store.js";

import {
  failureSignature,
} from "./reports-analytics.js";

import {
  matchesTestKey,
} from "./test-identity.js";

export const FINISHED: ReadonlySet<ExecutionJob["status"]> = new Set(["PASSED", "FAILED", "ERROR", "TIMEOUT"]);

export const NO_VALUE = "__none__";

export interface TestHistoryEntry {
  executionId: string;
  at: string;
  status: ExecutionTestResult["status"];
  durationMs?: number | undefined;
  trigger: ExecutionJob["trigger"];
  ciProvider?: CiProvider | undefined;
  branch?: string | undefined;
  environment?: string | undefined;
  message?: string | undefined;
  category?: ExecutionFailure["category"] | undefined;
  retries?: number | undefined;
}

export interface Breakdown {
  value: string;
  runs: number;
  passRate: number | null;
  lastStatus: ExecutionTestResult["status"];
  lastAt: string;
}

export interface TestHistoryStats {
  runs: number;
  passed: number;
  failed: number;
  skipped: number;
  flakyMarks: number;
  passRate: number | null;
  /** Result changes between consecutive (non-skipped) runs, over the transitions. */
  flipRate: number | null;
  avgDurationMs: number | null;
  p95DurationMs: number | null;
  firstSeenAt?: string | undefined;
  lastFailedAt?: string | undefined;
  lastPassedAt?: string | undefined;
  /** Consecutive identical outcomes from the most recent run. */
  streak?: { outcome: "PASS" | "FAIL" | "SKIP"; count: number } | undefined;
}

export interface TestHistory {
  test?: { name: string; suite: string; catalogTestId?: string | undefined } | undefined;
  entries: TestHistoryEntry[];
  stats: TestHistoryStats;
  byEnvironment: Breakdown[];
  byBranch: Breakdown[];
  failureGroups: Array<{ signature: string; message: string; count: number; lastAt: string; lastExecutionId: string }>;
}

/** PASS, FAIL or SKIP: FLAKY passed (on a retry). */
export function outcomeOf(status: ExecutionTestResult["status"]): "PASS" | "FAIL" | "SKIP" {
  return status === "FAILED" ? "FAIL" : status === "SKIPPED" ? "SKIP" : "PASS";
}

/** The examples of an outline share one catalog test: one that failed is what matters. */
export function decisiveResult(tests: ExecutionTestResult[]): ExecutionTestResult | undefined {
  return tests.find((test) => test.status === "FAILED") ?? tests.find((test) => test.status !== "SKIPPED") ?? tests[0];
}

/** Nearest-rank percentile of `values`. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] as number;
}

export function passRateOf(statuses: ExecutionTestResult["status"][]): number | null {
  const counted = statuses.filter((status) => status !== "SKIPPED");
  return counted.length === 0 ? null : counted.filter((status) => status !== "FAILED").length / counted.length;
}

export function environmentOf(job: ExecutionJob): string {
  return job.environment?.trim() || NO_VALUE;
}

export function branchOf(job: ExecutionJob): string {
  return job.ci?.branch?.trim() || NO_VALUE;
}

function breakdown(entries: TestHistoryEntry[], valueOf: (entry: TestHistoryEntry) => string): Breakdown[] {
  const groups = new Map<string, TestHistoryEntry[]>();
  for (const entry of entries) groups.set(valueOf(entry), [...(groups.get(valueOf(entry)) ?? []), entry]);

  return [...groups.entries()]
    .map(([value, items]) => ({
      value,
      runs: items.length,
      passRate: passRateOf(items.map((item) => item.status)),
      lastStatus: (items[0] as TestHistoryEntry).status,
      lastAt: (items[0] as TestHistoryEntry).at,
    }))
    .sort((left, right) => right.runs - left.runs || left.value.localeCompare(right.value));
}

/**
 * History of one test (by its key) across `executions` (newest first):
 * one entry per finished execution where the test appears, stability
 * statistics, breakdown by environment and branch, and grouped failures.
 */
export function buildTestHistory(executions: StoredExecution[], testKey: string): TestHistory {
  const entries: TestHistoryEntry[] = [];
  let test: TestHistory["test"];

  for (const { job, createdAt } of executions) {
    if (!FINISHED.has(job.status)) continue;
    const match = decisiveResult(job.result?.tests.filter((candidate) => matchesTestKey(candidate, testKey)) ?? []);
    if (!match) continue;

    test ??= { name: match.name, suite: match.suite, catalogTestId: match.catalogTestId };
    const failure = job.result?.failures.find((item) => item.testId === match.id);

    entries.push({
      executionId: job.id,
      at: job.finishedAt ?? job.startedAt ?? createdAt,
      status: match.status,
      durationMs: match.durationMs,
      trigger: job.trigger,
      ciProvider: job.ci?.provider,
      branch: job.ci?.branch,
      environment: job.environment,
      message: match.status === "FAILED" ? (failure?.message ?? match.failureMessage)?.split("\n")[0]?.slice(0, 500) : undefined,
      category: match.status === "FAILED" ? failure?.category : undefined,
      retries: match.retries,
    });
  }

  const statuses = entries.map((entry) => entry.status);
  const counted = entries.filter((entry) => entry.status !== "SKIPPED");
  const transitions = counted.length - 1;
  let flips = 0;
  for (let index = 1; index < counted.length; index += 1) {
    if (outcomeOf((counted[index] as TestHistoryEntry).status) !== outcomeOf((counted[index - 1] as TestHistoryEntry).status)) flips += 1;
  }

  const durations = entries.filter((entry) => entry.status !== "SKIPPED" && entry.durationMs !== undefined).map((entry) => entry.durationMs as number);
  const first = entries[0];
  let streakCount = 0;
  if (first) for (const entry of entries) { if (outcomeOf(entry.status) === outcomeOf(first.status)) streakCount += 1; else break; }

  const groups = new Map<string, TestHistory["failureGroups"][number]>();
  for (const entry of entries) {
    if (entry.status !== "FAILED") continue;
    const message = entry.message ?? "Failed without a message";
    const signature = failureSignature(message);
    const group = groups.get(signature);
    if (group) group.count += 1;
    else groups.set(signature, { signature, message, count: 1, lastAt: entry.at, lastExecutionId: entry.executionId });
  }

  return {
    test,
    entries,
    stats: {
      runs: entries.length,
      passed: statuses.filter((status) => status === "PASSED").length,
      failed: statuses.filter((status) => status === "FAILED").length,
      skipped: statuses.filter((status) => status === "SKIPPED").length,
      flakyMarks: statuses.filter((status) => status === "FLAKY").length,
      passRate: passRateOf(statuses),
      flipRate: transitions > 0 ? flips / transitions : null,
      avgDurationMs: durations.length > 0 ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : null,
      p95DurationMs: percentile(durations, 95),
      firstSeenAt: entries.at(-1)?.at,
      lastFailedAt: entries.find((entry) => entry.status === "FAILED")?.at,
      lastPassedAt: entries.find((entry) => entry.status === "PASSED" || entry.status === "FLAKY")?.at,
      streak: first ? { outcome: outcomeOf(first.status), count: streakCount } : undefined,
    },
    byEnvironment: breakdown(entries, (entry) => entry.environment?.trim() || NO_VALUE),
    byBranch: breakdown(entries, (entry) => entry.branch?.trim() || NO_VALUE),
    failureGroups: [...groups.values()].sort((left, right) => right.count - left.count),
  };
}
