import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  TestResultLinker,
} from "./contracts.js";

import type {
  ExecutionResult,
  ExecutionTestResult,
  SelectedTest,
} from "./model.js";

import {
  linkTestResults,
  unique,
} from "./result-linking.js";

function candidate(id: string, name: string, labels: string[] = []): SelectedTest {
  return { id, name, containerId: "c", containerName: "c", containerType: "Spec", path: "p", labels };
}

function outcome(name: string, tags: string[] = []): ExecutionTestResult {
  return { id: `r:${name}`, name, suite: "s", status: "PASSED", tags };
}

function result(...tests: ExecutionTestResult[]): ExecutionResult {
  return { total: tests.length, passed: tests.length, failed: 0, skipped: 0, flaky: 0, source: "junit-xml", tests, failures: [] };
}

const byName: TestResultLinker = {
  frameworkIds: ["demo"],
  link: (item, candidates) => unique(candidates.filter((option) => option.name === item.name)),
};

const candidates = [
  candidate("a:1", "adds", ["@smoke"]),
  candidate("a:5", "twice"),
  candidate("b:2", "twice"),
];

test("a unique match links the result and merges the catalog labels", () => {
  const linked = linkTestResults(result(outcome("adds", ["@own"])), candidates, ["demo"], [byName]);
  assert.equal(linked.tests[0]?.catalogTestId, "a:1");
  assert.deepEqual(linked.tests[0]?.tags, ["@smoke", "@own"]);
});

test("ambiguous or missing matches stay unlinked with their own tags", () => {
  const linked = linkTestResults(result(outcome("twice", ["@own"]), outcome("nope")), candidates, ["demo"], [byName]);
  assert.deepEqual(linked.tests.map((item) => [item.catalogTestId, item.tags]), [[undefined, ["@own"]], [undefined, []]]);
});

test("without a linker for the project's frameworks the result is untouched", () => {
  const original = result(outcome("adds"));
  assert.equal(linkTestResults(original, candidates, ["other"], [byName]), original);
});
