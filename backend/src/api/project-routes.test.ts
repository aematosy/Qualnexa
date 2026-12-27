import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import Fastify from "fastify";

import { useTempDatabase } from "../test-support/temp-database.js";
import { getProject, saveProject } from "../core/project/project-store.js";
import { getExecutionPreferences, saveExecutionPreferences } from "../core/execution/execution-preferences-store.js";
import type { ProjectManifest, ProjectSourceType, TestCatalog } from "../core/project/model.js";
import type { ProjectInspectionService } from "../core/inspection/project-inspection-service.js";
import { projectRoutes } from "./project-routes.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";
import { signedIn } from "../test-support/signed-in.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;

afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

function catalog(ids: string[]): TestCatalog {
  return {
    containers: [{
      id: "tests/a.spec.ts", frameworkId: "playwright", name: "a.spec.ts", path: "tests/a.spec.ts",
      vocabulary: { container: "Spec", test: "Test", label: "Tag" }, labels: [],
      tests: ids.map((id) => ({ id, name: id, path: "tests/a.spec.ts", labels: [] })),
    }],
    labels: [], selectors: [], testCount: ids.length,
  };
}

function project(type: ProjectSourceType, tests: string[]): ProjectManifest {
  return {
    id: "p1", name: "Checkout Web", source: { type, location: "/work/checkout" }, runtimes: [], buildTools: [], frameworks: [],
    testCatalog: catalog(tests), environments: [], executionProfiles: [], inspectionStatus: "INSPECTED",
  };
}

/** Stands in for the inspection: returns the catalog the "folder" has now, or fails like an unreadable path. */
async function setup(stored: ProjectManifest, onDisk: { tests?: string[]; error?: string }) {
  current = await useTempDatabase();
  await saveProject(INITIAL_WORKSPACE, stored);
  const inspections: { name: string; location: string }[] = [];
  const inspector = {
    async inspect(name: string, source: ProjectManifest["source"]): Promise<ProjectManifest> {
      inspections.push({ name, location: source.location });
      if (onDisk.error) throw new Error(onDisk.error);
      return { ...stored, id: "fresh-id", name, testCatalog: catalog(onDisk.tests ?? []), inspectedAt: "2026-12-08T10:00:00.000Z" };
    },
  } as unknown as ProjectInspectionService;
  const app = Fastify();
  signedIn(app);
  await projectRoutes(app, inspector);
  return { app, inspections };
}

test("a re-scan keeps the id and name, replaces the catalog and reports the diff", async () => {
  const { app, inspections } = await setup(project("LOCAL_PATH", ["a:1", "a:5", "a:9"]), { tests: ["a:1", "a:5", "a:12", "a:20"] });
  const response = await app.inject({ method: "POST", url: "/api/projects/p1/rescan" });
  assert.equal(response.statusCode, 200);
  const body = response.json() as { project: ProjectManifest; summary: unknown };
  assert.deepEqual(inspections, [{ name: "Checkout Web", location: "/work/checkout" }]);
  assert.equal(body.project.id, "p1");
  assert.equal(body.project.name, "Checkout Web");
  assert.equal(body.project.inspectedAt, "2026-12-08T10:00:00.000Z");
  assert.deepEqual(body.summary, { testsBefore: 3, testsAfter: 4, added: 2, removed: 1 });
  assert.equal((await getProject(INITIAL_WORKSPACE, "p1"))?.testCatalog.testCount, 4, "the new catalog is stored");
});

test("a re-scan keeps the project's execution preferences", async () => {
  const { app } = await setup(project("LOCAL_PATH", ["a:1"]), { tests: ["a:1"] });
  await saveExecutionPreferences({ projectId: "p1", customCommand: { command: "npx", args: ["playwright", "test"] } as never });
  assert.equal((await app.inject({ method: "POST", url: "/api/projects/p1/rescan" })).statusCode, 200);
  assert.deepEqual((await getExecutionPreferences("p1"))?.customCommand, { command: "npx", args: ["playwright", "test"] });
});

test("a failed inspection returns the cause and leaves the stored project untouched", async () => {
  const { app } = await setup(project("LOCAL_PATH", ["a:1", "a:2"]), { error: "ENOENT: no such file or directory, access '/work/checkout'" });
  const response = await app.inject({ method: "POST", url: "/api/projects/p1/rescan" });
  assert.equal(response.statusCode, 400);
  assert.match((response.json() as { message: string }).message, /ENOENT/);
  assert.equal((await getProject(INITIAL_WORKSPACE, "p1"))?.testCatalog.testCount, 2);
});

test("an uploaded project must be uploaded again", async () => {
  const { app, inspections } = await setup(project("LOCAL_UPLOAD", ["a:1"]), { tests: [] });
  const response = await app.inject({ method: "POST", url: "/api/projects/p1/rescan" });
  assert.equal(response.statusCode, 400);
  assert.match((response.json() as { message: string }).message, /Upload it again/);
  assert.equal(inspections.length, 0);
  assert.equal((await getProject(INITIAL_WORKSPACE, "p1"))?.testCatalog.testCount, 1);
});

test("a CI-only project has no code to scan", async () => {
  const { app, inspections } = await setup(project("CI", []), { tests: ["a:1"] });
  const response = await app.inject({ method: "POST", url: "/api/projects/p1/rescan" });
  assert.equal(response.statusCode, 400);
  assert.match((response.json() as { message: string }).message, /no code to scan/);
  assert.equal(inspections.length, 0);
});

test("an unknown project is a 404", async () => {
  const { app } = await setup(project("LOCAL_PATH", []), { tests: [] });
  assert.equal((await app.inject({ method: "POST", url: "/api/projects/nope/rescan" })).statusCode, 404);
});
