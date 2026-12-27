import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  getExecutionJob,
  resetExecutionMemory,
} from "./execution-store.js";

import {
  resetLogMemory,
} from "./execution-log-store.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import type {
  ExecutionPlan,
  ExecutionSelection,
} from "./model.js";

import type {
  ProjectManifest,
} from "../project/model.js";

import {
  ExecutionService,
} from "./execution-service.js";

import {
  MavenExecutionRecipeProvider,
} from "../../adapters/execution/maven/maven-execution-recipe-provider.js";

import {
  KarateSelectionStrategy,
} from "../../adapters/execution/karate/karate-selection-strategy.js";

import {
  CucumberSelectionStrategy,
} from "../../adapters/execution/cucumber/cucumber-selection-strategy.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

const service =
  new ExecutionService(
    [
      new MavenExecutionRecipeProvider([
        new KarateSelectionStrategy(),
        new CucumberSelectionStrategy("serenity"),
      ]),
    ],
    [],
    { execute: () => Promise.reject(new Error("not used")) },
  );

function project(frameworkId: string, container: string, testName: string): ProjectManifest {
  return {
    id: "p",
    name: "P",
    source: { type: "LOCAL_PATH", location: "/projects/p" },
    runtimes: [],
    buildTools: [{ type: "MAVEN", wrapperAvailable: false }],
    frameworks: [{
      id: frameworkId,
      displayName: frameworkId === "testng" ? "TestNG" : "Serenity BDD",
      capabilities: [],
      vocabulary: { container, test: testName, label: "Tag" },
      selectors: [],
    }],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
    environments: [],
    executionProfiles: [],
    inspectionStatus: "INSPECTED",
  };
}

function plan(selection: ExecutionSelection): ExecutionPlan {
  return {
    id: "plan", projectId: "p", projectName: "P", selection, selectedTests: [],
    containerCount: 0, testCount: 0, frameworks: [], runtimes: [], buildTools: [],
    readiness: [], status: "READY",
  };
}

const testng = project("testng", "Class", "Test");
const serenity = project("serenity", "Feature", "Scenario");

test("a selection the framework cannot apply blocks the plan", () => {
  const check = service.assessSelection(testng, plan({ type: "CONTAINER", containerId: "x" }));

  assert.equal(check?.id, "test-selection");
  assert.equal(check?.status, "BLOCKED");
  assert.match(check?.message ?? "", /cannot run the selected class for TestNG/);
  assert.equal(service.assessSelection(testng, plan({ type: "LABELS", labels: ["@a"] }))?.status, "BLOCKED");
});

test("a custom command with a partial selection only warns", () => {
  const check = service.assessSelection(
    testng,
    plan({ type: "TESTS", testIds: ["x"] }),
    { projectId: "p", customCommand: { executable: "mvn", arguments: ["test"] } },
  );

  assert.equal(check?.status, "WARNING");
  assert.match(check?.message ?? "", /not applied/);
});

test("no check when everything runs or the framework applies the selection", () => {
  assert.equal(service.assessSelection(testng, plan({ type: "ALL" })), undefined);
  assert.equal(service.assessSelection(serenity, plan({ type: "CONTAINER", containerId: "x" })), undefined);
  assert.equal(service.assessSelection(serenity, plan({ type: "TESTS", testIds: ["x"] })), undefined);
  assert.equal(service.assessSelection(serenity, plan({ type: "LABELS", labels: ["@a"] })), undefined);
});

test("a new execution records the plan's selection and planned test count", async () => {
  const database = await useTempDatabase();

  try {
    const smoke = { ...plan({ type: "LABELS", labels: ["@smoke"], labelMatch: "ANY" }), testCount: 4 };
    const job = await service.createJob(serenity, smoke, "MANUAL");

    resetExecutionMemory();
    resetLogMemory();

    const stored = await getExecutionJob(INITIAL_WORKSPACE, job.id);
    assert.deepEqual(stored?.selection, { type: "LABELS", labels: ["@smoke"], labelMatch: "ANY" });
    assert.equal(stored?.plannedTestCount, 4);
  } finally {
    resetExecutionMemory();
    resetLogMemory();
    await database.dispose();
  }
});
