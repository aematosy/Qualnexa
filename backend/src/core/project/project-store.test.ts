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

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;

afterEach(async () => {
  await current?.dispose();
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

test("projects survive a reopen", async () => {
  current = await useTempDatabase();

  await saveProject(manifest("a", "/projects/a", "A"));
  await saveProject(manifest("b", "/projects/b", "B"));


  assert.deepEqual((await listProjects()).map((project) => project.id), ["a", "b"]);
  assert.equal((await getProject("b"))?.name, "B");
  assert.equal(await getProject("missing"), undefined);
});

test("re-registering a location keeps the id and replaces the manifest", async () => {
  current = await useTempDatabase();

  await saveProject(manifest("original", "/projects/a", "First"));

  const stored =
    await saveProject(manifest("new-random-id", "/projects/a", "Second"));

  assert.equal(stored.id, "original");
  assert.equal((await listProjects()).length, 1);
  assert.equal((await getProject("original"))?.name, "Second");
  assert.equal(await getProject("new-random-id"), undefined);
});
