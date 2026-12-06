import assert from "node:assert/strict";

import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  test,
} from "node:test";

import {
  parseAllureResults,
} from "./allure-results-parser.js";

test("Allure results: passed, failed, broken, skipped and a retried test that ends green", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qualnexa-allure-"));

  try {
    const write = (name: string, value: unknown) => writeFileSync(join(directory, `${name}-result.json`), JSON.stringify(value));
    const labels = [{ name: "suite", value: "Checkout" }, { name: "tag", value: "smoke" }];

    write("a", { uuid: "a", historyId: "h-pay", name: "pays with card", status: "passed", start: 0, stop: 1200, labels });
    write("b", { uuid: "b", historyId: "h-total", name: "computes total", status: "failed", statusDetails: { message: "expected 34 but was 12", trace: "at total()" }, start: 0, stop: 300, labels });
    write("c", { uuid: "c", historyId: "h-login", name: "logs in", status: "broken", statusDetails: { message: "Connection refused" }, start: 0, stop: 50 });
    write("d", { uuid: "d", historyId: "h-skip", name: "skipped one", status: "skipped" });
    write("e1", { uuid: "e1", historyId: "h-retry", name: "search", status: "failed", start: 0, stop: 100 });
    write("e2", { uuid: "e2", historyId: "h-retry", name: "search", status: "passed", start: 200, stop: 300 });
    writeFileSync(join(directory, "x-container.json"), "{}");
    writeFileSync(join(directory, "broken-result.json"), "not json");

    const result = await parseAllureResults(directory);
    assert.ok(result);
    assert.deepEqual([result.total, result.passed, result.failed, result.skipped, result.flaky, result.source], [5, 2, 2, 1, 1, "allure"]);

    const byName = Object.fromEntries(result.tests.map((item) => [item.name, item]));
    assert.equal(byName["pays with card"]?.suite, "Checkout");
    assert.deepEqual(byName["pays with card"]?.tags, ["@smoke"]);
    assert.deepEqual([byName.search?.status, byName.search?.retries], ["FLAKY", 1]);
    assert.deepEqual(result.failures.map((failure) => [failure.testName, failure.category]).sort(), [["computes total", "ASSERTION"], ["logs in", "NETWORK"]]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a directory without Allure results gives no result", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qualnexa-allure-"));
  try {
    assert.equal(await parseAllureResults(directory), undefined);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
