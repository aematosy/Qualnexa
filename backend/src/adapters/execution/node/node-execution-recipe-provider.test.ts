import assert from "node:assert/strict";
import { join } from "node:path";

import {
  test,
} from "node:test";

import type {
  ExecutionPlan,
  ExecutionSelection,
  SelectedTest,
} from "../../../core/execution/model.js";

import type {
  ProjectManifest,
} from "../../../core/project/model.js";

import {
  NodeExecutionRecipeProvider,
} from "./node-execution-recipe-provider.js";

const provider = new NodeExecutionRecipeProvider();

const project: ProjectManifest = {
  id: "p",
  name: "web",
  source: { type: "LOCAL_PATH", location: "/projects/web" },
  runtimes: [],
  buildTools: [{ type: "NPM", wrapperAvailable: false }],
  frameworks: [{ id: "playwright", displayName: "Playwright", capabilities: [], vocabulary: { container: "Spec", test: "Test", label: "Tag" }, selectors: [] }],
  testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
  environments: [{ id: "chromium", displayName: "chromium" }],
  executionProfiles: [],
  inspectionStatus: "INSPECTED",
};

const spec = "tests/cart.spec.ts";

function selected(name: string): SelectedTest {
  return { id: `${spec}:${name}`, name, containerId: spec, containerName: spec, containerType: "Spec", path: spec, labels: [] };
}

function plan(selection: ExecutionSelection, tests: SelectedTest[] = [], environment?: string): ExecutionPlan {
  return {
    id: "plan", projectId: "p", projectName: "web", selection, environment, selectedTests: tests,
    containerCount: 0, testCount: tests.length, frameworks: [], runtimes: [], buildTools: [], readiness: [], status: "READY",
  };
}

const context = { reportsDirectory: "/data/reports/job-1" };

test("asks for JUnit in the execution's reports directory and keeps console + HTML", async () => {
  const invocation = await provider.createInvocation(project, plan({ type: "ALL" }), context);

  assert.deepEqual(invocation.arguments, ["playwright", "test", "--reporter=list,junit,html"]);
  assert.deepEqual(invocation.environment, {
    PLAYWRIGHT_JUNIT_OUTPUT_FILE: join("/data/reports/job-1", "playwright-junit.xml"),
    PLAYWRIGHT_HTML_OPEN: "never",
  });
});

test("selection by spec, test and tag is kept", async () => {
  const bySpec = await provider.createInvocation(project, plan({ type: "CONTAINER", containerId: spec }, [selected("adds item")]), context);
  assert.deepEqual(bySpec.arguments.slice(0, 3), ["playwright", "test", spec]);

  const located = [{ ...selected("adds item"), line: 7 }, { ...selected("adds item"), id: `${spec}:12`, line: 12 }];
  const byTest = await provider.createInvocation(project, plan({ type: "TESTS", testIds: [] }, located), context);
  assert.deepEqual(byTest.arguments.slice(0, 4), ["playwright", "test", `${spec}:7`, `${spec}:12`]);
  assert.ok(!byTest.arguments.includes("--grep"));

  // Catalogs inspected before lines were recorded keep the title filter.
  const legacy = await provider.createInvocation(project, plan({ type: "TESTS", testIds: [] }, [selected("adds item")]), context);
  assert.deepEqual(legacy.arguments.slice(0, 5), ["playwright", "test", spec, "--grep", "adds item"]);

  const byTag = await provider.createInvocation(project, plan({ type: "LABELS", labels: ["@smoke"], labelMatch: "ANY" }), context);
  assert.ok(byTag.arguments.includes("--grep"));
  assert.ok(byTag.arguments.includes("--reporter=list,junit,html"));
});

test("environment: --project only for Playwright projects, QUALNEXA_ENVIRONMENT always", async () => {
  const chromium = await provider.createInvocation(project, plan({ type: "ALL" }, [], "chromium"), context);
  assert.deepEqual(chromium.arguments.slice(2, 4), ["--project", "chromium"]);
  assert.equal(chromium.environment?.QUALNEXA_ENVIRONMENT, "chromium");

  const qa = await provider.createInvocation(project, plan({ type: "ALL" }, [], "qa"), context);
  assert.ok(!qa.arguments.includes("--project"));
  assert.equal(qa.environment?.QUALNEXA_ENVIRONMENT, "qa");
});
