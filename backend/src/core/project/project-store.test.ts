import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import type {
  ProjectManifest,
} from "./model.js";

import {
  getProject,
  listProjects,
  saveProject,
} from "./project-store.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

let current: ReturnType<typeof useTempDatabase> | undefined;

afterEach(() => {
  current?.dispose();
  current = undefined;
});

function manifest(
  id: string,
  location: string,
  name: string,
): ProjectManifest {
  return {
    id,
    name,
    source: { type: "LOCAL_PATH", location },
    runtimes: [],
    buildTools: [],
    frameworks: [],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
    environments: [],
    executionProfiles: [],
    inspectionStatus: "INSPECTED",
  };
}

test("projects survive a reopen", () => {
  current = useTempDatabase();

  saveProject(manifest("a", "/projects/a", "A"));
  saveProject(manifest("b", "/projects/b", "B"));

  current.reopen();

  assert.deepEqual(listProjects().map((project) => project.id), ["a", "b"]);
  assert.equal(getProject("b")?.name, "B");
  assert.equal(getProject("missing"), undefined);
});

test("re-registering a location keeps the id and replaces the manifest", () => {
  current = useTempDatabase();

  saveProject(manifest("original", "/projects/a", "First"));

  const stored =
    saveProject(manifest("new-random-id", "/projects/a", "Second"));

  assert.equal(stored.id, "original");
  assert.equal(listProjects().length, 1);
  assert.equal(getProject("original")?.name, "Second");
  assert.equal(getProject("new-random-id"), undefined);
});
