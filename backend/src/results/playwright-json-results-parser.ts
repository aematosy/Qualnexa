import type {
  ExecutionFailure,
  ExecutionResult,
  ExecutionTestResult,
} from "../core/execution/model.js";

import {
  normalizeFailureCategory,
} from "./junit-xml-results-parser.js";

interface PlaywrightError {
  message?: string;
  stack?: string;
}

interface PlaywrightRun {
  status?: string;
  duration?: number;
  retry?: number;
  error?: PlaywrightError;
  errors?: PlaywrightError[];
}

interface PlaywrightTest {
  projectName?: string;
  status?: "expected" | "unexpected" | "flaky" | "skipped";
  results?: PlaywrightRun[];
}

interface PlaywrightSpec {
  title?: string;
  file?: string;
  line?: number;
  tags?: string[];
  tests?: PlaywrightTest[];
}

interface PlaywrightSuite {
  title?: string;
  file?: string;
  specs?: PlaywrightSpec[];
  suites?: PlaywrightSuite[];
}

interface PlaywrightReport {
  config?: unknown;
  suites?: PlaywrightSuite[];
}

/** The `json` reporter of Playwright: an object with `config` and `suites`. */
export function isPlaywrightJson(document: unknown): document is PlaywrightReport {
  return Boolean(document)
    && typeof document === "object"
    && !Array.isArray(document)
    && typeof (document as PlaywrightReport).config === "object"
    && Array.isArray((document as PlaywrightReport).suites);
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

function clean(text: string | undefined): string | undefined {
  return text?.replace(ANSI, "").trim() || undefined;
}

const STATUS: Record<NonNullable<PlaywrightTest["status"]>, ExecutionTestResult["status"]> = {
  expected: "PASSED",
  unexpected: "FAILED",
  flaky: "FLAKY",
  skipped: "SKIPPED",
};

/**
 * Converts reports of Playwright's JSON reporter into the normalized result.
 * Each spec and project is one test named like the JUnit reporter does
 * (`describe › title`, suite = spec file), so the Playwright catalog linker
 * applies; `flaky` (passed on retry) counts as passed and flaky.
 */
export function parsePlaywrightJson(reports: PlaywrightReport[]): ExecutionResult | undefined {
  const tests: ExecutionTestResult[] = [];
  const failures: ExecutionFailure[] = [];
  let durationMs = 0;

  const visit = (suite: PlaywrightSuite, file: string | undefined, titles: string[]) => {
    const suiteFile = suite.file ?? file;
    // The top suite of a file is titled with the file path: not part of the test name.
    const path = suite.file && suite.title === suite.file ? titles : suite.title ? [...titles, suite.title] : titles;

    for (const spec of suite.specs ?? []) {
      const specFile = spec.file ?? suiteFile ?? "playwright";
      const name = [...path, spec.title ?? "test"].join(" › ");

      for (const test of spec.tests ?? []) {
        const status = STATUS[test.status ?? "skipped"] ?? "SKIPPED";
        const runs = test.results ?? [];
        const last = runs.at(-1);
        const elapsed = last?.duration;
        durationMs += runs.reduce((sum, run) => sum + (run.duration ?? 0), 0);
        const error = last?.error ?? last?.errors?.[0] ?? runs.findLast((run) => run.error)?.error;
        const message = clean(error?.message)?.split("\n")[0];
        const id = `playwright:${specFile}:${spec.line ?? 0}:${test.projectName ?? ""}`;

        tests.push({
          id,
          name,
          suite: specFile,
          status,
          durationMs: elapsed,
          retries: Math.max(0, runs.length - 1),
          tags: [...new Set((spec.tags ?? []).map((tag) => (tag.startsWith("@") ? tag : `@${tag}`)))],
          ...(status === "FAILED" ? { failureMessage: message ?? `Test failed (${last?.status ?? "unexpected"})`, stacktrace: clean(error?.stack), failureType: last?.status } : {}),
        });

        if (status === "FAILED") {
          failures.push({
            testId: id,
            testName: name,
            suite: specFile,
            category: last?.status === "timedOut" ? "TIMEOUT" : normalizeFailureCategory(message ?? "Test failed", clean(error?.stack)),
            message: message ?? `Test failed (${last?.status ?? "unexpected"})`,
            stacktrace: clean(error?.stack),
          });
        }
      }
    }

    for (const child of suite.suites ?? []) visit(child, suiteFile, path);
  };

  for (const report of reports) {
    for (const suite of report.suites ?? []) visit(suite, undefined, []);
  }

  if (tests.length === 0) return undefined;
  const count = (status: ExecutionTestResult["status"]) => tests.filter((test) => test.status === status).length;

  return {
    total: tests.length,
    passed: count("PASSED") + count("FLAKY"),
    failed: count("FAILED"),
    skipped: count("SKIPPED"),
    flaky: count("FLAKY"),
    durationMs,
    source: "playwright-json",
    tests,
    failures,
  };
}
