import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  ExecutionTestResult,
  SelectedTest,
} from "../../core/execution/model.js";

import {
  PlaywrightResultLinker,
} from "./playwright-result-linker.js";

const linker = new PlaywrightResultLinker();

function planned(path: string, line: number, name: string): SelectedTest {
  return { id: `${path}:${line}`, name, containerId: path, containerName: path, containerType: "Spec", path, line, labels: [] };
}

function reported(suite: string, name: string): ExecutionTestResult {
  return { id: `${suite}:${suite}:${name}`, name, suite, status: "PASSED", tags: [] };
}

const candidates = [
  planned("tests/cart.spec.ts", 7, "adds items to the cart @smoke"),
  planned("tests/checkout.spec.ts", 4, "computes shipping @smoke"),
  planned("tests/dup.spec.ts", 3, "same title"),
  planned("tests/dup.spec.ts", 9, "same title"),
];

test("spec path relative to testDir and describe titles are resolved", () => {
  assert.equal(linker.link(reported("cart.spec.ts", "adds items to the cart @smoke"), candidates)?.id, "tests/cart.spec.ts:7");
  assert.equal(linker.link(reported("checkout.spec.ts", "checkout › computes shipping @smoke"), candidates)?.id, "tests/checkout.spec.ts:4");
});

test("repeated titles in a spec and other specs stay unlinked", () => {
  assert.equal(linker.link(reported("dup.spec.ts", "same title"), candidates), undefined);
  assert.equal(linker.link(reported("other.spec.ts", "computes shipping @smoke"), candidates), undefined);
});
