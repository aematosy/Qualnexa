import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  describeUnexpectedError,
  resolveProcessOutcome,
} from "./execution-outcome.js";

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

test("PASSED with green results and exit 0, or no results and exit 0", () => {
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 0, result: results(2, 0) }).status, "PASSED");
  assert.equal(resolveProcessOutcome({ ...base, exitCode: 0 }).status, "PASSED");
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

test("a report with 0 tests is an ERROR even with exit 0, and names the planned tests", () => {
  const empty = resolveProcessOutcome({ ...base, exitCode: 0, result: results(0, 0), plannedTestCount: 1 });
  assert.equal(empty.status, "ERROR");
  assert.match(empty.error ?? "", /1 test\(s\) were planned but the framework reported 0 tests/);
  assert.match(empty.error ?? "", /@ignore/);
});
