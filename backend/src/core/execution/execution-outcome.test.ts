import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  describeUnexpectedError,
  resolveProcessOutcome,
} from "./execution-outcome.js";

import {
  deriveLifecycleStatus,
  deriveTestResultStatus,
} from "./execution-status.js";

import type {
  ExecutionResult,
} from "./model.js";

function results(
  total: number,
  failed: number,
): ExecutionResult {
  return { total, passed: total - failed, failed, skipped: 0, flaky: 0, source: "junit-xml", tests: [], failures: [] };
}

const base = {
  wasCancelled: false,
  timedOut: false,
  timeoutMs: 30 * 60 * 1000,
};

test("FAILED only when parsed results show failing tests", () => {
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 1, result: results(2, 1) }).status, "FAILED");
});

test("PASSED only with green results and exit 0", () => {
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 0, result: results(2, 0) }).status, "PASSED");
});

test("NO_RESULTS when the process ends well but no test results prove that tests ran", () => {
  const outcome = resolveProcessOutcome({ ...base, exitCode: 0 });
  assert.equal(outcome.status, "NO_RESULTS");
  assert.match(outcome.error ?? "", /no test results were found/);
});

test("ERROR when green results but non-zero exit, or non-zero exit without results", () => {
  const greenButBroken = resolveProcessOutcome({ ...base, exitCode: 1, result: results(2, 0) });
  assert.equal(greenButBroken.status, "ERROR");
  assert.match(greenButBroken.error ?? "", /exited with code 1/);

  const noResults = resolveProcessOutcome({ ...base, exitCode: 3 });
  assert.equal(noResults.status, "ERROR");
  assert.match(noResults.error ?? "", /no test results/);

  // An empty report (0 tests) proves nothing either.
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 2, result: results(0, 0) }).status, "ERROR");
});

test("cancellation and timeout win over everything else", () => {
  assert.equal(resolveProcessOutcome({ ...base, wasCancelled: true, timedOut: true, exitCode: -1 }).status, "CANCELLED");

  const timeout = resolveProcessOutcome({ ...base, timedOut: true, timeoutMs: 1500, exitCode: -1 });
  assert.equal(timeout.status, "TIMEOUT");
  assert.match(timeout.error ?? "", /2 second\(s\)/);
});

test("start errors are explained", () => {
  const notFound = Object.assign(new Error("spawn nope ENOENT"), { code: "ENOENT" });
  assert.match(describeUnexpectedError(notFound, "fallback"), /command not found/);
  assert.equal(describeUnexpectedError("weird", "fallback"), "fallback");
});

test("a report with 0 tests and exit 0 is NO_RESULTS and names the planned tests", () => {
  const empty = resolveProcessOutcome({ ...base, exitCode: 0, result: results(0, 0), plannedTestCount: 1 });
  assert.equal(empty.status, "NO_RESULTS");
  assert.match(empty.error ?? "", /1 test\(s\) were planned but the framework reported 0 tests/);
  assert.match(empty.error ?? "", /@ignore/);
});

test("NO_RESULTS is a completed run without a test verdict", () => {
  assert.equal(deriveLifecycleStatus("NO_RESULTS"), "COMPLETED");
  assert.equal(deriveTestResultStatus(undefined), "NO_RESULTS");
  assert.equal(deriveTestResultStatus(results(0, 0)), "NO_RESULTS");
});

test("a run whose tests were all skipped is NO_RESULTS, not PASSED", () => {
  const skipped: ExecutionResult = { ...results(3, 0), passed: 0, skipped: 3 };
  const outcome = resolveProcessOutcome({ ...base, exitCode: 0, result: skipped });
  assert.equal(outcome.status, "NO_RESULTS");
  assert.match(outcome.error ?? "", /All 3 test\(s\) were skipped/);
  assert.equal(deriveTestResultStatus(skipped), "NO_RESULTS");

  assert.equal(resolveProcessOutcome({ ...base, exitCode: 0, result: { ...skipped, passed: 1, skipped: 2 } }).status, "PASSED");
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 1, result: skipped }).status, "ERROR");
});

test("damaged result files prevent a green run, but do not hide known failures", () => {
  const unreadableReports = ["a.xml", "b.xml", "c.xml", "d.xml"];
  const green = resolveProcessOutcome({ ...base, exitCode: 0, result: results(2, 0), unreadableReports });
  assert.equal(green.status, "ERROR");
  assert.match(green.error ?? "", /4 result file\(s\).*a\.xml, b\.xml, c\.xml and 1 more/);

  assert.equal(resolveProcessOutcome({ ...base, exitCode: 0, unreadableReports }).status, "ERROR");
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 1, result: results(2, 1), unreadableReports }).status, "FAILED");
  assert.equal(resolveProcessOutcome({ ...base, wasCancelled: true, exitCode: -1, unreadableReports }).status, "CANCELLED");
});
