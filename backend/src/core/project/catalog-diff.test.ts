import assert from "node:assert/strict";
import { test } from "node:test";

import { diffCatalogs } from "./catalog-diff.js";
import type { TestCatalog } from "./model.js";

function catalog(...ids: string[][]): TestCatalog {
  return {
    containers: ids.map((tests, index) => ({
      id: `c${index}`, frameworkId: "playwright", name: `c${index}`, path: `c${index}`,
      vocabulary: { container: "Spec", test: "Test", label: "Tag" }, labels: [],
      tests: tests.map((id) => ({ id, name: id, path: `c${index}`, labels: [] })),
    })),
    labels: [], selectors: [], testCount: ids.flat().length,
  };
}

test("counts added and removed tests by id across containers", () => {
  assert.deepEqual(
    diffCatalogs(catalog(["a", "b"], ["c"]), catalog(["a"], ["c", "d", "e"])),
    { testsBefore: 3, testsAfter: 4, added: 2, removed: 1 },
  );
});

test("an unchanged catalog reports no changes", () => {
  assert.deepEqual(diffCatalogs(catalog(["a"]), catalog(["a"])), { testsBefore: 1, testsAfter: 1, added: 0, removed: 0 });
});

test("an empty previous catalog counts every test as added", () => {
  assert.deepEqual(diffCatalogs(catalog(), catalog(["a", "b"])), { testsBefore: 0, testsAfter: 2, added: 2, removed: 0 });
});
