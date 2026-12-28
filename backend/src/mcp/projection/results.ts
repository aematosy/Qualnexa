import { z } from "zod";

import { VERDICTS } from "../../core/ai/agents/analysis-agents.js";
import { RUN_CHANGES } from "../../core/analytics/run-insights.js";
import { diagnose, logEvent } from "./diagnosis.js";
import { idOf, nameOf, textWithCode } from "./safe-text.js";

/**
 * What an AI app receives. Each result is written here from nothing, field by
 * field, and checked against its model: something new in the data of Qualnexa
 * does not go out until someone adds it here. A field of free text exists only
 * in `WithCode`, which needs the permission for the code.
 */

/** Names and ids have passed by `safe-text`; everything else is a number, a date or one of a list. */
const name = z.string().max(170);
const id = z.string().max(300);
const count = z.number().int().nonnegative();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/);
const status = z.enum(["QUEUED", "RUNNING", "PASSED", "FAILED", "NO_RESULTS", "ERROR", "CANCELLED", "TIMEOUT", "SKIPPED"]).catch("ERROR");
const category = z.enum(["ASSERTION", "TIMEOUT", "HTTP_ERROR", "NETWORK", "ELEMENT_NOT_FOUND", "ENVIRONMENT", "CONFIGURATION", "TEST_DATA", "RUNTIME", "BUILD", "UNKNOWN"]).catch("UNKNOWN");
const numbers = z.record(z.string().regex(/^[a-zA-Z]{1,30}$/), z.number().nullable());
const counts = z.strictObject({ total: count, passed: count, failed: count, skipped: count });
/** Words of Qualnexa, see `diagnosis.ts`. */
const error = z.strictObject({
  summary: z.string().max(200), errorType: z.string().regex(/^[A-Za-z]{1,80}$/).optional(), expected: z.string().max(16).optional(), actual: z.string().max(16).optional(),
  httpStatus: count.optional(), timeoutMs: count.optional(), file: z.string().regex(/^[\w.-]{1,130}$/).optional(), line: count.optional(),
});
const selection = z.strictObject({ type: z.enum(["ALL", "CONTAINER", "TESTS", "LABELS"]), tests: count.optional(), labels: z.array(name).optional() });
/** Only with the permission for the code. */
const detail = z.string().max(4_100).optional();

export const SafeProject = z.strictObject({ id, name: name.optional(), frameworks: z.array(name), tests: count, labels: z.array(name), environments: z.array(name) });
export const SafeRun = z.strictObject({
  id, project: name.optional(), projectId: id.optional(), status, createdAt: date.optional(), selection: selection.optional(), environment: name.optional(), durationMs: z.number().optional(),
  tests: counts.optional(), error: error.optional(), errorDetail: detail,
});
export const SafeRunDetail = SafeRun.extend({
  frameworks: z.array(name), exitCode: z.number().int().optional(),
  failures: z.array(z.strictObject({ test: name.optional(), catalogTestId: id.optional(), category, error, errorDetail: detail })),
});
const SafeOutcome = z.strictObject({ executionId: id, createdAt: date.optional(), status, durationMs: z.number().optional(), environment: name.optional(), branch: name.optional(), error: error.optional(), errorDetail: detail });
export const SafeHistory = z.strictObject({ test: name.optional(), history: z.array(SafeOutcome) });
export const SafeOverview = z.strictObject({
  period: z.strictObject({ days: count, from: date, to: date }), kpis: numbers, previous: numbers,
  projects: z.array(z.strictObject({ id, name: name.optional(), executions: count, passRate: z.number().nullable(), last: status.optional() })),
  failingTests: z.array(z.strictObject({ name: name.optional(), project: name.optional(), catalogTestId: id.optional(), failures: count, runs: count, lastExecutionId: id.optional() })),
  unstableTests: z.array(z.strictObject({ name: name.optional(), project: name.optional(), passes: count, failures: count })),
  failureCategories: z.array(z.strictObject({ category, count })),
  active: z.array(z.strictObject({ id, project: name.optional(), status })),
});
export const SafeFailureGroup = z.strictObject({
  category, error, errorDetail: detail, occurrences: count, testCount: count, lastSeenAt: date.optional(), lastExecutionId: id.optional(),
  tests: z.array(z.strictObject({ name: name.optional(), project: name.optional(), catalogTestId: id.optional() })), projects: z.array(name),
});
const SafeSide = z.strictObject({
  id, status, startedAt: date.optional(), environment: name.optional(), branch: name.optional(), commit: z.string().regex(/^[0-9a-f]{7,12}$/i).optional(), selection: selection.optional(), durationMs: z.number().optional(), tests: counts.optional(),
});
export const SafeComparison = z.strictObject({
  project: name.optional(), projectId: id.optional(), base: SafeSide.extend({ chosen: z.enum(["asked", "last that passed"]) }), run: SafeSide, counts: z.record(z.enum(RUN_CHANGES), count), moreTests: count,
  tests: z.array(z.strictObject({
    name: name.optional(), catalogTestId: id.optional(), change: z.enum(RUN_CHANGES), durationMs: z.number().optional(), baseDurationMs: z.number().optional(), category: category.optional(), error: error.optional(), errorDetail: detail,
  })),
});
const period = z.strictObject({ days: count, from: date, to: date });
const SafeTest = z.strictObject({ name: name.optional(), project: name.optional(), projectId: id.optional(), catalogTestId: id.optional() });
export const SafeFlaky = z.strictObject({
  period, testsChecked: count, testsWithFewRuns: count, moreTests: count,
  tests: z.array(SafeTest.extend({ runs: count, passes: count, failures: count, passedOnRetry: count, changes: count, sameCommit: z.boolean(), lastFailedAt: date.optional(), lastFailedExecutionId: id.optional() })),
});
const SafeSlowTest = SafeTest.extend({ environment: name.optional(), runs: count, medianMs: z.number(), p95Ms: z.number(), previousMedianMs: z.number().optional(), lastExecutionId: id.optional() });
export const SafeSlow = z.strictObject({ period, testsMeasured: count, slowest: z.array(SafeSlowTest), slowerThanBefore: z.array(SafeSlowTest) });
export const SafeLog = z.strictObject({ linesRead: count, events: z.array(z.strictObject({ line: count, stream: z.enum(["stdout", "stderr", "qualnexa"]), text: z.string().max(400) })), withoutDetail: count, text: z.string().max(12_100).optional() });
const LEVEL = z.enum(["LOW", "MEDIUM", "HIGH"]);
export const SafeAnalysis = z.strictObject({
  completed: z.boolean(), risk: LEVEL.optional(), note: z.string().max(200).optional(), summary: detail, nextSteps: z.array(z.string().max(4_100)).optional(),
  findings: z.array(z.strictObject({
    test: name.optional(), catalogTestId: id.optional(), verdict: z.enum(VERDICTS), confidence: z.number(), owner: z.enum(["DEVELOPMENT", "QA", "DEVOPS", "DATA"]),
    rootCause: detail, evidence: z.array(z.string().max(4_100)).optional(), suggestedFix: detail,
  })).optional(),
});

/** What the tools of the domain give. It is not trusted to be what it says. */
type Raw = Record<string, any>;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value : []);
const names = (value: unknown, max = 40): string[] => (Array.isArray(value) ? value : []).slice(0, max).flatMap((item) => nameOf(item, 80) ?? []);
const countsOf = (tests?: Raw) => (tests ? { total: tests.total, passed: tests.passed, failed: tests.failed, skipped: tests.skipped } : undefined);
const NOTHING_KNOWN = { summary: "It failed. Open the run in Qualnexa to read the message" };

export function projections(code: boolean) {
  const errorOf = (text: unknown) => (typeof text === "string" && text ? diagnose(text) ?? NOTHING_KNOWN : undefined);
  const detailOf = (text: unknown, max?: number) => (code && typeof text === "string" && text ? textWithCode(text, max) : undefined);
  const selectionOf = (value?: Raw) => (value ? { type: value.type, tests: Array.isArray(value.testIds) ? value.testIds.length : undefined, labels: value.labels ? names(value.labels) : undefined } : undefined);
  const runOf = (run: Raw) => ({
    id: run.id, project: nameOf(run.project), projectId: idOf(run.projectId), status: run.status, createdAt: run.createdAt, selection: selectionOf(run.selection), environment: nameOf(run.environment, 80),
    durationMs: run.durationMs, tests: countsOf(run.tests), error: errorOf(run.error), errorDetail: detailOf(run.error),
  });

  const testOf = (test: Raw) => ({ name: nameOf(test.name), project: nameOf(test.project), projectId: idOf(test.projectId), catalogTestId: idOf(test.catalogTestId) });
  const periodOf = (value: Raw) => ({ days: value.days, from: value.from, to: value.to });
  const sideOf = (side: Raw) => ({
    id: side.id, status: side.status, startedAt: side.startedAt, environment: nameOf(side.environment, 80), branch: nameOf(side.branch, 120), commit: /^[0-9a-f]{7,12}$/i.test(side.commit) ? side.commit : undefined,
    selection: selectionOf(side.selection), durationMs: side.durationMs, tests: countsOf(side.tests),
  });
  const slowOf = (test: Raw) => ({ ...testOf(test), environment: nameOf(test.environment, 80), runs: test.runs, medianMs: test.medianMs, p95Ms: test.p95Ms, previousMedianMs: test.previousMedianMs, lastExecutionId: idOf(test.lastExecutionId) });

  return {
    list_projects: (raw: unknown) => z.array(SafeProject).parse(list(raw).map((project) => ({
      id: project.id, name: nameOf(project.name), frameworks: names(project.frameworks), tests: project.tests, labels: names(project.labels), environments: names(project.environments),
    }))),

    list_executions: (raw: unknown) => z.array(SafeRun).parse(list(raw).map(runOf)),

    get_execution: (raw: Raw) => SafeRunDetail.parse({
      ...runOf(raw), frameworks: names(raw.frameworks), exitCode: raw.exitCode,
      failures: list(raw.failures).map((failure) => ({ test: nameOf(failure.test), catalogTestId: idOf(failure.catalogTestId), category: failure.category, error: errorOf(failure.message) ?? NOTHING_KNOWN, errorDetail: detailOf(failure.message) })),
    }),

    get_test_history: (raw: Raw) => SafeHistory.parse({
      test: nameOf(raw.test),
      history: list(Array.isArray(raw) ? raw : raw.history).map((entry) => ({
        executionId: entry.executionId, createdAt: entry.createdAt, status: entry.status, durationMs: entry.durationMs, environment: nameOf(entry.environment, 80), branch: nameOf(entry.branch, 120),
        error: errorOf(entry.message), errorDetail: detailOf(entry.message),
      })),
    }),

    compare_runs: (raw: Raw) => SafeComparison.parse({
      project: nameOf(raw.project), projectId: idOf(raw.projectId), base: { ...sideOf(raw.base), chosen: raw.base.chosen }, run: sideOf(raw.run), counts: raw.counts, moreTests: raw.moreTests,
      tests: list(raw.tests).map((test) => ({
        name: nameOf(test.name), catalogTestId: idOf(test.catalogTestId), change: test.change, durationMs: test.durationMs, baseDurationMs: test.baseDurationMs, category: test.category,
        error: errorOf(test.message), errorDetail: detailOf(test.message, 600),
      })),
    }),

    find_flaky_tests: (raw: Raw) => SafeFlaky.parse({
      period: periodOf(raw.period), testsChecked: raw.testsChecked, testsWithFewRuns: raw.testsWithFewRuns, moreTests: raw.moreTests,
      tests: list(raw.tests).map((test) => ({
        ...testOf(test), runs: test.runs, passes: test.passes, failures: test.failures, passedOnRetry: test.passedOnRetry, changes: test.changes, sameCommit: test.sameCommit,
        lastFailedAt: test.lastFailedAt, lastFailedExecutionId: idOf(test.lastFailedExecutionId),
      })),
    }),

    find_slow_tests: (raw: Raw) => SafeSlow.parse({
      period: periodOf(raw.period), testsMeasured: raw.testsMeasured, slowest: list(raw.slowest).map(slowOf), slowerThanBefore: list(raw.slowerThanBefore).map(slowOf),
    }),

    quality_overview: (raw: Raw) => SafeOverview.parse({
      period: { days: raw.period.days, from: raw.period.from, to: raw.period.to }, kpis: raw.kpis, previous: raw.previous,
      projects: list(raw.projects).map((project) => ({ id: project.id, name: nameOf(project.name), executions: project.executions, passRate: project.passRate, last: project.last })),
      failingTests: list(raw.failingTests).map((test) => ({ name: nameOf(test.name), project: nameOf(test.project), catalogTestId: idOf(test.catalogTestId), failures: test.failures, runs: test.runs, lastExecutionId: idOf(test.lastExecutionId) })),
      unstableTests: list(raw.unstableTests).map((test) => ({ name: nameOf(test.name), project: nameOf(test.project), passes: test.passes, failures: test.failures })),
      failureCategories: list(raw.failureCategories).map((item) => ({ category: item.category, count: item.count })),
      active: list(raw.active).map((run) => ({ id: run.id, project: nameOf(run.project), status: run.status })),
    }),

    search_failures: (raw: unknown) => z.array(SafeFailureGroup).parse(list(raw).map((group) => ({
      category: group.category, error: errorOf(group.sampleMessage) ?? NOTHING_KNOWN, errorDetail: detailOf(group.sampleMessage), occurrences: group.occurrences, testCount: group.testCount,
      lastSeenAt: group.lastSeenAt, lastExecutionId: idOf(group.lastExecutionId), projects: names(group.projects),
      tests: list(group.tests).map((test) => ({ name: nameOf(test.name), project: nameOf(test.projectName), catalogTestId: idOf(test.catalogTestId) })),
    }))),

    get_execution_logs: (raw: string) => {
      const lines = raw ? raw.split("\n") : [];
      const events = lines.flatMap((written, index) => {
        const [, mark, line = ""] = /^(?:\[(stderr|qualnexa)\] )?(.*)$/s.exec(written) ?? [];
        const text = logEvent(line);
        return text ? [{ line: index + 1, stream: mark ?? "stdout", text }] : [];
      });
      return SafeLog.parse({ linesRead: lines.length, events: events.slice(-80), withoutDetail: lines.length - events.length, text: detailOf(raw, 9_000) });
    },

    /** The analysis was given the code, and even the name of the test is written by a model: it only goes out if it is one of the run. */
    get_ai_triage: ({ analysis, tests }: { analysis: Raw; tests: { name: string; catalogTestId?: string | undefined }[] }) => {
      if (!analysis.findings) return SafeAnalysis.parse({ completed: false, note: "No completed AI analysis for this run." });
      return SafeAnalysis.parse({
        completed: true, risk: analysis.risk, summary: detailOf(analysis.summary),
        findings: list(analysis.findings).map((finding) => {
          const test = tests.find((item) => (item.catalogTestId !== undefined && item.catalogTestId === finding.catalogTestId) || item.name === finding.test);
          return {
            test: nameOf(test?.name), catalogTestId: idOf(test?.catalogTestId), verdict: finding.verdict, confidence: finding.confidence, owner: finding.owner,
            rootCause: detailOf(finding.rootCause), evidence: code ? list(finding.evidence).map((item) => detailOf(item)) : undefined, suggestedFix: detailOf(finding.suggestedFix),
          };
        }),
        nextSteps: code ? list(analysis.nextSteps).map((item) => detailOf(item)) : undefined,
        note: code ? undefined : "What the analysis wrote may quote the code of the tests, which this app may not read. The person can read it in Qualnexa.",
      });
    },

    /** Only reached with its permission. */
    get_test_source: (raw: string) => {
      if (!code) throw new Error("Without the permission for the code.");
      return textWithCode(raw, 9_000);
    },
  };
}
