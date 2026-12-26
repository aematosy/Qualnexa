import type {
  ExecutionJob,
  ExecutionTestResult,
} from "../execution/model.js";

import type {
  StoredExecution,
} from "../execution/execution-store.js";

import {
  branchOf,
  environmentOf,
  outcomeOf,
} from "../analytics/test-history.js";

import {
  testKeyOf,
} from "../analytics/test-identity.js";

import type {
  NotificationEvent,
  NotificationRule,
  Origin,
} from "./model.js";

const FINISHED: ReadonlySet<ExecutionJob["status"]> = new Set(["PASSED", "FAILED", "ERROR", "TIMEOUT"]);
const FAILING: ReadonlySet<ExecutionJob["status"]> = new Set(["FAILED", "ERROR", "TIMEOUT"]);
/**
 * Whether the execution deserves an "execution failed" alert: also when the
 * framework reported 0 tests, but not when a command simply has no reports.
 */
export function isFailingExecution(job: ExecutionJob): boolean {
  return FAILING.has(job.status) || (job.status === "NO_RESULTS" && job.result !== undefined);
}

const FLAKY_WINDOW = 10;
const PASS_RATE_DAYS = 7;
const PASS_RATE_MIN_EXECUTIONS = 3;
const DAY_MS = 86_400_000;

export interface AffectedTest {
  testKey: string;
  name: string;
  suite: string;
  message?: string | undefined;
}

export interface DetectedEvents {
  scope: { environment: string; branch: string };
  origin: Origin;
  failed?: { tests: AffectedTest[] } | undefined;
  regression?: { tests: AffectedTest[]; previousExecutionId: string } | undefined;
  recovered?: { previousExecutionId: string; previousStatus: ExecutionJob["status"] } | undefined;
  newFlaky?: { tests: AffectedTest[] } | undefined;
  /** Pass rate of the project's executions over 7 days, without and with this one. */
  passRate: { before: number | null; after: number | null; executions: number };
}

function affected(job: ExecutionJob, test: ExecutionTestResult): AffectedTest {
  const failure = job.result?.failures.find((item) => item.testId === test.id);
  return {
    testKey: testKeyOf(test),
    name: test.name,
    suite: test.suite,
    message: (failure?.message ?? test.failureMessage)?.split("\n").find((line) => line.trim())?.trim().slice(0, 200),
  };
}

function passRate(jobs: ExecutionJob[]): number | null {
  return jobs.length === 0 ? null : jobs.filter((job) => job.status === "PASSED").length / jobs.length;
}

/**
 * What a finished execution means for notifications, given the project's
 * stored executions (any order; the execution itself may be included).
 * Comparisons use the same environment + branch ("scope").
 */
export function detectEvents(job: ExecutionJob, history: StoredExecution[], now = Date.now()): DetectedEvents {
  const scope = { environment: environmentOf(job), branch: branchOf(job) };
  const origin: Origin = job.trigger === "CI" ? "CI" : "LOCAL";
  const finishedAt = (item: StoredExecution) => Date.parse(item.job.finishedAt ?? item.createdAt);

  const others = history
    .filter((item) => item.job.id !== job.id && item.job.projectId === job.projectId && FINISHED.has(item.job.status))
    .sort((left, right) => finishedAt(right) - finishedAt(left));

  const sameScope = others.filter((item) => environmentOf(item.job) === scope.environment && branchOf(item.job) === scope.branch);
  const previous = sameScope[0]?.job;
  const tests = job.result?.tests ?? [];
  const detected: DetectedEvents = { scope, origin, passRate: { before: null, after: null, executions: 0 } };

  if (isFailingExecution(job)) {
    detected.failed = { tests: tests.filter((test) => test.status === "FAILED").map((test) => affected(job, test)) };
  }

  if (previous) {
    // The examples of an outline may share a key: a failed one is not hidden by the next.
    const before = new Map<string, ExecutionTestResult["status"]>();
    for (const test of previous.result?.tests ?? []) {
      if (before.get(testKeyOf(test)) !== "FAILED") before.set(testKeyOf(test), test.status);
    }
    const regressions = tests.filter((test) => test.status === "FAILED" && (before.get(testKeyOf(test)) === "PASSED" || before.get(testKeyOf(test)) === "FLAKY"));
    if (regressions.length > 0) detected.regression = { tests: regressions.map((test) => affected(job, test)), previousExecutionId: previous.id };

    if (job.status === "PASSED" && FAILING.has(previous.status)) {
      detected.recovered = { previousExecutionId: previous.id, previousStatus: previous.status };
    }
  }

  // A test becomes unstable when this run brings both outcomes into its last runs.
  const unstable = tests.filter((test) => {
    if (test.status === "SKIPPED") return false;
    const key = testKeyOf(test);
    const earlier = sameScope
      .flatMap((item) => item.job.result?.tests.filter((candidate) => testKeyOf(candidate) === key).map((candidate) => candidate.status) ?? [])
      .filter((status) => status !== "SKIPPED")
      .slice(0, FLAKY_WINDOW);
    const isUnstable = (statuses: ExecutionTestResult["status"][]) => statuses.includes("FLAKY") || new Set(statuses.map(outcomeOf)).size > 1;
    return isUnstable([test.status, ...earlier.slice(0, FLAKY_WINDOW - 1)]) && !isUnstable(earlier);
  });
  if (unstable.length > 0) detected.newFlaky = { tests: unstable.map((test) => affected(job, test)) };

  const windowStart = now - PASS_RATE_DAYS * DAY_MS;
  const recent = others.filter((item) => finishedAt(item) >= windowStart).map((item) => item.job);
  const withThis = FINISHED.has(job.status) ? [job, ...recent] : recent;
  detected.passRate = { before: passRate(recent), after: passRate(withThis), executions: withThis.length };

  return detected;
}

/** Glob with `*` (any characters). */
function globMatches(pattern: string, value: string): boolean {
  const regex = new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  return regex.test(value);
}

/** Events of `detected` that `rule` should notify for `job`. */
export function eventsForRule(rule: NotificationRule, job: ExecutionJob, detected: DetectedEvents): NotificationEvent[] {
  if (!rule.enabled || rule.channelIds.length === 0) return [];

  const { filters } = rule;
  if (filters.projectIds.length > 0 && !filters.projectIds.includes(job.projectId)) return [];
  if (filters.environments.length > 0 && !filters.environments.includes(detected.scope.environment)) return [];
  if (filters.branches.length > 0 && !filters.branches.some((pattern) => globMatches(pattern, detected.scope.branch))) return [];
  if (filters.origins.length > 0 && !filters.origins.includes(detected.origin)) return [];

  return rule.events.filter((event) => {
    switch (event) {
      case "EXECUTION_FAILED": return Boolean(detected.failed);
      case "REGRESSION": return Boolean(detected.regression);
      case "RECOVERED": return Boolean(detected.recovered);
      case "NEW_FLAKY": return Boolean(detected.newFlaky);
      case "PASS_RATE_DROP": {
        const threshold = rule.passRateThreshold;
        const { before, after, executions } = detected.passRate;
        return threshold !== null && before !== null && after !== null && executions >= PASS_RATE_MIN_EXECUTIONS && before >= threshold && after < threshold;
      }
      default: return false;
    }
  });
}
