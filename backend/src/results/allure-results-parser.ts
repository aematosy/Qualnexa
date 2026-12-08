import {
  readFile,
  readdir,
} from "node:fs/promises";

import {
  join,
} from "node:path";

import type {
  ExecutionFailure,
  ExecutionResult,
  ExecutionTestResult,
} from "../core/execution/model.js";

import {
  normalizeFailureCategory,
} from "./junit-xml-results-parser.js";

interface AllureResult {
  uuid?: string;
  historyId?: string;
  name?: string;
  fullName?: string;
  status?: string;
  statusDetails?: { message?: string; trace?: string; flaky?: boolean };
  start?: number;
  stop?: number;
  labels?: { name?: string; value?: string }[];
}

function label(result: AllureResult, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = result.labels?.find((item) => item.name === name)?.value;
    if (value) return value;
  }
  return undefined;
}

/**
 * Converts Allure result files (`*-result.json`) in `directory` into the
 * normalized result. Retries of one test share a historyId: the last attempt
 * decides the outcome, and a pass after an earlier failure counts as FLAKY.
 * `failed` and `broken` are failures; `skipped` is skipped.
 */
export async function parseAllureResults(directory: string): Promise<ExecutionResult | undefined> {
  let files: string[];

  try {
    files = (await readdir(directory)).filter((file) => file.endsWith("-result.json") && !file.startsWith("."));
  } catch {
    return undefined;
  }

  const attempts = new Map<string, AllureResult[]>();

  for (const file of files) {
    try {
      const result = JSON.parse(await readFile(join(directory, file), "utf8")) as AllureResult;
      if (!result || typeof result !== "object" || !result.name) continue;
      const key = result.historyId ?? result.fullName ?? result.uuid ?? file;
      attempts.set(key, [...(attempts.get(key) ?? []), result]);
    } catch {
      // Not an Allure result: ignored.
    }
  }

  if (attempts.size === 0) {
    return undefined;
  }

  const tests: ExecutionTestResult[] = [];
  const failures: ExecutionFailure[] = [];
  let durationMs = 0;

  for (const [key, runs] of attempts) {
    const ordered = [...runs].sort((left, right) => (left.stop ?? 0) - (right.stop ?? 0));
    const last = ordered.at(-1) as AllureResult;
    const failedBefore = ordered.slice(0, -1).some((run) => run.status === "failed" || run.status === "broken");
    const finalStatus = last.status === "passed"
      ? (failedBefore || last.statusDetails?.flaky ? "FLAKY" : "PASSED")
      : last.status === "skipped" || last.status === "unknown"
        ? "SKIPPED"
        : "FAILED";

    const elapsed = last.start !== undefined && last.stop !== undefined ? Math.max(0, last.stop - last.start) : undefined;
    durationMs += elapsed ?? 0;

    const suite = label(last, "suite", "testClass", "parentSuite", "feature", "package") ?? (last.fullName?.split(/[#.](?=[^#.]*$)/)[0] ?? "allure");
    const message = last.statusDetails?.message?.trim();
    const id = `allure:${key}`;

    tests.push({
      id,
      name: last.name as string,
      suite,
      status: finalStatus,
      durationMs: elapsed,
      retries: ordered.length - 1,
      tags: (last.labels ?? []).filter((item) => item.name === "tag" && item.value).map((item) => (item.value?.startsWith("@") ? item.value : `@${item.value}`)),
      ...(finalStatus === "FAILED" ? { failureMessage: message, stacktrace: last.statusDetails?.trace, failureType: last.status } : {}),
    });

    if (finalStatus === "FAILED") {
      failures.push({
        testId: id,
        testName: last.name as string,
        suite,
        category: last.status === "broken" && !message ? "RUNTIME" : normalizeFailureCategory(message ?? "Unknown failure", last.statusDetails?.trace),
        message: message ?? (last.status === "broken" ? "Test broken" : "Test failed"),
        stacktrace: last.statusDetails?.trace,
      });
    }
  }

  const count = (status: ExecutionTestResult["status"]) => tests.filter((test) => test.status === status).length;

  return {
    total: tests.length,
    passed: count("PASSED") + count("FLAKY"),
    failed: count("FAILED"),
    skipped: count("SKIPPED"),
    flaky: count("FLAKY"),
    durationMs,
    source: "allure",
    tests,
    failures,
  };
}
