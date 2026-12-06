import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  ExecutionTestResult,
  SelectedTest,
} from "../../core/execution/model.js";

import {
  PytestResultLinker,
} from "./pytest-result-linker.js";

const linker = new PytestResultLinker();

function planned(id: string): SelectedTest {
  const [path = ""] = id.split("::");
  return { id, name: id.split("::").pop() ?? id, containerId: path, containerName: path, containerType: "File", path, labels: [] };
}

function reported(suite: string, name: string): ExecutionTestResult {
  return { id: `pytest:${suite}:${name}`, name, suite, status: "PASSED", tags: [] };
}

const candidates = [
  planned("tests/test_cart.py::test_total"),
  planned("tests/test_cart.py::test_total_parametrized"),
  planned("tests/test_cart.py::TestCart::test_add_item"),
  planned("tests/api/test_users.py::test_total"),
];

test("module functions, class methods and parametrized cases link to their node id", () => {
  assert.equal(linker.link(reported("tests.test_cart", "test_total"), candidates)?.id, "tests/test_cart.py::test_total");
  assert.equal(linker.link(reported("tests.test_cart", "test_total_parametrized[prices0-3]"), candidates)?.id, "tests/test_cart.py::test_total_parametrized");
  assert.equal(linker.link(reported("tests.test_cart.TestCart", "test_add_item"), candidates)?.id, "tests/test_cart.py::TestCart::test_add_item");
  assert.equal(linker.link(reported("tests.api.test_users", "test_total"), candidates)?.id, "tests/api/test_users.py::test_total");
});

test("unknown tests and a project-level root prefix", () => {
  assert.equal(linker.link(reported("tests.test_cart", "test_missing"), candidates), undefined);
  // The catalog may sit one folder above pytest's rootdir.
  assert.equal(linker.link(reported("test_cart", "test_total"), [planned("tests/test_cart.py::test_total")])?.id, "tests/test_cart.py::test_total");
});
