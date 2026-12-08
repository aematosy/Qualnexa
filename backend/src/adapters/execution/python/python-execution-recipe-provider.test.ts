import assert from "node:assert/strict";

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
  PythonExecutionRecipeProvider,
} from "./python-execution-recipe-provider.js";

import {
  PythonBuildCommandAdapter,
  resolvePythonInterpreter,
} from "./python-build-command-adapter.js";

const project: ProjectManifest = {
  id: "p",
  name: "api",
  source: { type: "LOCAL_PATH", location: "/projects/api" },
  runtimes: [],
  buildTools: [{ type: "PIP", wrapperAvailable: false }],
  frameworks: [{ id: "pytest", displayName: "Pytest", capabilities: [], vocabulary: { container: "Module", test: "Test", label: "Marker" }, selectors: [] }],
  testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
  environments: [],
  executionProfiles: [],
  inspectionStatus: "INSPECTED",
};

const file = "tests/test_cart.py";

function selected(id: string): SelectedTest {
  return { id, name: id, containerId: file, containerName: file, containerType: "Module", path: file, labels: [] };
}

function plan(selection: ExecutionSelection, tests: SelectedTest[] = [], environment?: string): ExecutionPlan {
  return {
    id: "plan", projectId: "p", projectName: "api", selection, environment, selectedTests: tests,
    containerCount: 0, testCount: tests.length, frameworks: [], runtimes: [], buildTools: [], readiness: [], status: "READY",
  };
}

const provider = new PythonExecutionRecipeProvider();
const context = { reportsDirectory: "/data/reports/job-1" };
const junit = "--junitxml=/data/reports/job-1/pytest-junit.xml";

test("builds pytest arguments for every selection type", async () => {
  assert.deepEqual((await provider.createInvocation(project, plan({ type: "ALL" }), context)).arguments, ["-m", "pytest", junit]);

  assert.deepEqual(
    (await provider.createInvocation(project, plan({ type: "CONTAINER", containerId: file }, [selected(`${file}::test_a`)]), context)).arguments,
    ["-m", "pytest", file, junit],
  );

  assert.deepEqual(
    (await provider.createInvocation(project, plan({ type: "TESTS", testIds: [] }, [selected(`${file}::TestCart::test_add`), selected(`${file}::test_b`)]), context)).arguments,
    ["-m", "pytest", `${file}::TestCart::test_add`, `${file}::test_b`, junit],
  );

  assert.deepEqual(
    (await provider.createInvocation(project, plan({ type: "LABELS", labels: ["@smoke", "@api"], labelMatch: "ALL" }), context)).arguments,
    ["-m", "pytest", "-m", "smoke and api", junit],
  );

  assert.deepEqual(
    (await provider.createInvocation(project, plan({ type: "LABELS", labels: ["@smoke"], labelMatch: "ANY", containerId: file }, [selected(`${file}::test_a`)]), context)).arguments,
    ["-m", "pytest", file, "-m", "smoke", junit],
  );
});

test("passes the environment as QUALNEXA_ENVIRONMENT and every selection applies", async () => {
  const invocation = await provider.createInvocation(project, plan({ type: "ALL" }, [], "qa"), context);
  assert.deepEqual(invocation.environment, { QUALNEXA_ENVIRONMENT: "qa" });
  assert.equal(provider.canApplySelection(), true);
});

test("prefers the project's virtual environment", () => {
  assert.equal(resolvePythonInterpreter("/p", (path) => path === "/p/venv/bin/python"), "/p/venv/bin/python");
  assert.equal(resolvePythonInterpreter("/p", (path) => path.startsWith("/p/.venv") || path.startsWith("/p/venv")), "/p/.venv/bin/python");
  assert.equal(resolvePythonInterpreter("/p", () => false), "python3");

  const specification = new PythonBuildCommandAdapter().createProcessSpecification(project, { tasks: [], properties: {}, arguments: ["-m", "pytest"], environment: { QUALNEXA_ENVIRONMENT: "qa" } });
  assert.deepEqual([specification.arguments, specification.workingDirectory, specification.environment], [["-m", "pytest"], "/projects/api", { QUALNEXA_ENVIRONMENT: "qa" }]);
});
