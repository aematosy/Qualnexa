import type { ExecutionFailure, ExecutionJob, ExecutionTestResult } from "../execution/model.js";
import type { StoredExecution } from "../execution/execution-store.js";
import { isSlower, median } from "./comparison-analytics.js";
import { branchOf, decisiveResult, environmentOf, FINISHED, NO_VALUE, outcomeOf, percentile } from "./test-history.js";
import { projectTestKey, testKeyOf } from "./test-identity.js";

/** What changed between two runs, and which tests are unstable or slow. Only from stored executions. */

/** In the order in which they matter. */
export const RUN_CHANGES = ["NEW_FAILURE", "FAILS_WITHOUT_BASE", "STILL_FAILING", "FIXED", "SLOWER", "NOT_RUN", "ADDED", "UNCHANGED"] as const;
export type RunChange = (typeof RUN_CHANGES)[number];

export interface ChangedTest {
  name: string;
  suite: string;
  catalogTestId?: string | undefined;
  change: Exclude<RunChange, "UNCHANGED">;
  durationMs?: number | undefined;
  baseDurationMs?: number | undefined;
  category?: ExecutionFailure["category"] | undefined;
  message?: string | undefined;
}

function byTest(job: ExecutionJob): Map<string, ExecutionTestResult> {
  const groups = new Map<string, ExecutionTestResult[]>();
  for (const test of job.result?.tests ?? []) {
    const key = testKeyOf(test);
    const group = groups.get(key);
    if (group) group.push(test);
    else groups.set(key, [test]);
  }
  return new Map([...groups].flatMap(([key, tests]) => { const test = decisiveResult(tests); return test ? [[key, test]] : []; }));
}

function changeOf(before: ExecutionTestResult | undefined, now: ExecutionTestResult | undefined): RunChange {
  const was = before ? outcomeOf(before.status) : "SKIP";
  const is = now ? outcomeOf(now.status) : "SKIP";
  if (is === "FAIL") return was === "PASS" ? "NEW_FAILURE" : was === "FAIL" ? "STILL_FAILING" : "FAILS_WITHOUT_BASE";
  if (is === "SKIP") return was === "SKIP" ? "UNCHANGED" : "NOT_RUN";
  if (was === "FAIL") return "FIXED";
  if (was === "SKIP") return "ADDED";
  return isSlower(before?.durationMs ?? null, now?.durationMs ?? null) ? "SLOWER" : "UNCHANGED";
}

export function compareRuns(base: ExecutionJob, job: ExecutionJob): { counts: Record<RunChange, number>; tests: ChangedTest[] } {
  const before = byTest(base);
  const now = byTest(job);
  const counts = Object.fromEntries(RUN_CHANGES.map((change) => [change, 0])) as Record<RunChange, number>;
  const tests: ChangedTest[] = [];
  for (const key of new Set([...now.keys(), ...before.keys()])) {
    const [was, is] = [before.get(key), now.get(key)];
    const change = changeOf(was, is);
    counts[change] += 1;
    const test = is ?? was;
    if (change === "UNCHANGED" || !test) continue;
    const failure = is?.status === "FAILED" ? job.result?.failures.find((item) => item.testId === is.id) : undefined;
    tests.push({
      name: test.name, suite: test.suite, catalogTestId: test.catalogTestId, change, durationMs: is?.durationMs, baseDurationMs: was?.durationMs,
      category: failure?.category, message: is?.status === "FAILED" ? failure?.message ?? is.failureMessage : undefined,
    });
  }
  tests.sort((left, right) => RUN_CHANGES.indexOf(left.change) - RUN_CHANGES.indexOf(right.change) || left.name.localeCompare(right.name));
  return { counts, tests };
}

interface Seen { test: ExecutionTestResult; job: ExecutionJob; at: string }

/** Each test of each project with its results, newest first: one for each finished run. */
function resultsByTest(executions: StoredExecution[]): Map<string, Seen[]> {
  const found = new Map<string, Seen[]>();
  for (const { job, createdAt } of executions) {
    if (!FINISHED.has(job.status)) continue;
    for (const test of byTest(job).values()) {
      const key = projectTestKey(job.projectId, test);
      const seen = { test, job, at: job.finishedAt ?? createdAt };
      const list = found.get(key);
      if (list) list.push(seen);
      else found.set(key, [seen]);
    }
  }
  return found;
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}

const identityOf = ({ test, job }: Seen) => ({ name: test.name, suite: test.suite, catalogTestId: test.catalogTestId, projectId: job.projectId, projectName: job.projectName });

/** With fewer results a test cannot have changed twice. */
export const ENOUGH_RUNS = 3;

export interface FlakyTest extends ReturnType<typeof identityOf> {
  runs: number;
  passes: number;
  failures: number;
  passedOnRetry: number;
  /** Changes between one run and the next in the same environment and branch. */
  changes: number;
  /** It passed and failed with the same commit in the same environment. */
  sameCommit: boolean;
  lastFailedAt?: string | undefined;
  lastFailedExecutionId?: string | undefined;
}

/** One change is a test that broke or was fixed, and other environment or branch is other thing to test. */
export function findFlakyTests(executions: StoredExecution[]): { testsChecked: number; testsWithFewRuns: number; tests: FlakyTest[] } {
  const tests: FlakyTest[] = [];
  let testsChecked = 0;
  let testsWithFewRuns = 0;
  for (const all of resultsByTest(executions).values()) {
    const seen = all.filter(({ test }) => test.status !== "SKIPPED");
    const newest = seen[0];
    if (!newest) continue;
    testsChecked += 1;
    const fails = ({ test }: Seen) => test.status === "FAILED";
    const changes = groupBy(seen, ({ job }) => `${environmentOf(job)}\n${branchOf(job)}`)
      .reduce((sum, group) => sum + group.filter((item, index) => index > 0 && fails(item) !== fails(group[index - 1]!)).length, 0);
    const sameCommit = groupBy(seen.filter(({ job }) => job.ci?.commit), ({ job }) => `${environmentOf(job)}\n${job.ci?.commit}`)
      .some((group) => group.some(fails) && !group.every(fails));
    const passedOnRetry = seen.filter(({ test }) => test.status === "FLAKY").length;
    if (passedOnRetry === 0 && !sameCommit && changes < 2) {
      if (seen.length < ENOUGH_RUNS) testsWithFewRuns += 1;
      continue;
    }
    const failures = seen.filter(fails);
    tests.push({
      ...identityOf(newest), runs: seen.length, passes: seen.length - failures.length, failures: failures.length, passedOnRetry, changes, sameCommit,
      lastFailedAt: failures[0]?.at, lastFailedExecutionId: failures[0]?.job.id,
    });
  }
  tests.sort((left, right) => right.changes + right.passedOnRetry - (left.changes + left.passedOnRetry) || right.runs - left.runs || left.name.localeCompare(right.name));
  return { testsChecked, testsWithFewRuns, tests };
}

export interface SlowTest extends ReturnType<typeof identityOf> {
  environment?: string | undefined;
  runs: number;
  medianMs: number;
  p95Ms: number;
  /** Of the previous period of the same length, when there are enough runs in both. */
  previousMedianMs?: number | undefined;
  lastExecutionId: string;
}

/** Only the times that it passed: a failure ends before, or waits for something that never comes. */
export function findSlowTests(executions: StoredExecution[], since: number): { testsMeasured: number; slowest: SlowTest[]; slowerThanBefore: SlowTest[] } {
  const measured: SlowTest[] = [];
  for (const all of resultsByTest(executions).values()) {
    const timed = all.filter(({ test }) => outcomeOf(test.status) === "PASS" && test.durationMs !== undefined);
    for (const group of groupBy(timed, ({ job }) => environmentOf(job))) {
      const now = group.filter(({ at }) => Date.parse(at) >= since);
      const newest = now[0];
      if (!newest) continue;
      const times = now.map(({ test }) => test.durationMs as number);
      const before = group.filter(({ at }) => Date.parse(at) < since).map(({ test }) => test.durationMs as number);
      const environment = environmentOf(newest.job);
      measured.push({
        ...identityOf(newest), environment: environment === NO_VALUE ? undefined : environment, runs: now.length, medianMs: median(times) as number, p95Ms: percentile(times, 95) as number,
        previousMedianMs: times.length >= ENOUGH_RUNS && before.length >= ENOUGH_RUNS ? median(before) ?? undefined : undefined, lastExecutionId: newest.job.id,
      });
    }
  }
  const growth = (test: SlowTest) => test.medianMs - (test.previousMedianMs ?? test.medianMs);
  return {
    testsMeasured: measured.length,
    slowest: [...measured].sort((left, right) => right.medianMs - left.medianMs || left.name.localeCompare(right.name)),
    slowerThanBefore: measured.filter((test) => isSlower(test.previousMedianMs ?? null, test.medianMs)).sort((left, right) => growth(right) - growth(left)),
  };
}
