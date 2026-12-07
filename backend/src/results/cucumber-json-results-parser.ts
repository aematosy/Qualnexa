import type {
  ExecutionFailure,
  ExecutionResult,
  ExecutionStepResult,
  ExecutionTestResult,
} from "../core/execution/model.js";

import {
  normalizeFailureCategory,
} from "./junit-xml-results-parser.js";

interface CucumberResult {
  status?: string;
  duration?: number;
  error_message?: string;
}

interface CucumberStep {
  keyword?: string;
  name?: string;
  result?: CucumberResult;
}

interface CucumberElement {
  id?: string;
  type?: string;
  keyword?: string;
  name?: string;
  line?: number;
  tags?: { name?: string }[];
  steps?: CucumberStep[];
  before?: CucumberStep[];
  after?: CucumberStep[];
}

interface CucumberFeature {
  uri?: string;
  name?: string;
  elements?: CucumberElement[];
}

/** A Cucumber JSON report: an array of features, each with `elements`. */
export function isCucumberJson(document: unknown): document is CucumberFeature[] {
  return Array.isArray(document)
    && document.length > 0
    && document.every((feature) => feature && typeof feature === "object" && Array.isArray((feature as CucumberFeature).elements));
}

const NANOS_PER_MS = 1_000_000;

function stepStatus(status: string | undefined): ExecutionStepResult["status"] {
  if (status === "passed") return "PASSED";
  if (status === "skipped") return "SKIPPED";
  return status ? "FAILED" : undefined;
}

/**
 * Converts Cucumber JSON reports (Cucumber-JVM, Serenity, cucumber-js) into
 * the normalized result: one test per scenario (outline rows included),
 * background steps added to the scenario that follows them. A scenario
 * fails when a step or hook fails, or when a step is undefined, pending or
 * ambiguous (Cucumber's default strict mode); it is skipped when every step
 * was skipped.
 */
export function parseCucumberJson(documents: CucumberFeature[][]): ExecutionResult | undefined {
  const tests: ExecutionTestResult[] = [];
  const failures: ExecutionFailure[] = [];
  let durationMs = 0;

  for (const features of documents) {
    for (const feature of features) {
      const suite = feature.name?.trim() || feature.uri || "cucumber";
      let background: CucumberStep[] = [];

      for (const element of feature.elements ?? []) {
        if (element.type === "background") {
          background = element.steps ?? [];
          continue;
        }

        const steps = [...background, ...(element.steps ?? [])];
        const hooks = [...(element.before ?? []), ...(element.after ?? [])];
        const statuses = [...steps, ...hooks].map((step) => step.result?.status ?? "undefined");
        const elapsedNs = [...steps, ...hooks].reduce((sum, step) => sum + (step.result?.duration ?? 0), 0);
        const elapsed = Math.round(elapsedNs / NANOS_PER_MS);
        durationMs += elapsed;

        const failedStep = [...hooks.filter((hook) => hook.result?.status === "failed"), ...steps].find((step) => step.result?.status === "failed");
        const unfinished = steps.find((step) => ["undefined", "pending", "ambiguous"].includes(step.result?.status ?? "undefined"));
        const stepStatuses = steps.map((step) => step.result?.status);

        const status: ExecutionTestResult["status"] = failedStep || unfinished || statuses.includes("failed")
          ? "FAILED"
          : steps.length === 0 || stepStatuses.every((value) => value === "skipped")
            ? "SKIPPED"
            : "PASSED";

        const name = element.name?.trim() || element.keyword || "Scenario";
        const id = `cucumber:${feature.uri ?? suite}:${element.line ?? tests.length}`;
        const describe = (step: CucumberStep) => `${(step.keyword ?? "").trim()} ${step.name ?? ""}`.trim();

        const message = failedStep
          ? (failedStep.result?.error_message ?? "").split("\n")[0]?.trim() || `Step failed: ${describe(failedStep)}`
          : unfinished
            ? `${unfinished.result?.status === "pending" ? "Pending" : unfinished.result?.status === "ambiguous" ? "Ambiguous" : "Undefined"} step: ${describe(unfinished)}`
            : undefined;

        tests.push({
          id,
          name,
          suite,
          status,
          durationMs: elapsed,
          tags: [...new Set((element.tags ?? []).map((tag) => tag.name ?? "").filter(Boolean).map((tag) => (tag.startsWith("@") ? tag : `@${tag}`)))],
          steps: steps.map((step) => ({
            keyword: (step.keyword ?? "").trim(),
            text: step.name ?? "",
            status: stepStatus(step.result?.status),
            durationMs: step.result?.duration !== undefined ? Math.round(step.result.duration / NANOS_PER_MS) : undefined,
          })),
          ...(status === "FAILED" ? { failureMessage: message, stacktrace: failedStep?.result?.error_message, failureType: failedStep ? "failed" : unfinished?.result?.status ?? "undefined" } : {}),
        });

        if (status === "FAILED") {
          failures.push({
            testId: id,
            testName: name,
            suite,
            category: failedStep ? normalizeFailureCategory(message ?? "", failedStep.result?.error_message) : "CONFIGURATION",
            message: message ?? "Scenario failed",
            stacktrace: failedStep?.result?.error_message,
          });
        }
      }
    }
  }

  if (tests.length === 0) return undefined;
  const count = (status: ExecutionTestResult["status"]) => tests.filter((test) => test.status === status).length;

  return {
    total: tests.length,
    passed: count("PASSED"),
    failed: count("FAILED"),
    skipped: count("SKIPPED"),
    flaky: 0,
    durationMs,
    source: "cucumber-json",
    tests,
    failures,
  };
}
