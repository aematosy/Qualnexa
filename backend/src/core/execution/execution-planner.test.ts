import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import type {
  ProjectManifest,
} from "../project/model.js";

import {
  ExecutionPlanner,
} from "./execution-planner.js";

const vocabulary = { container: "Feature", test: "Scenario", label: "Tag" };

const project: ProjectManifest = {
  id: "k",
  name: "karate",
  source: { type: "LOCAL_PATH", location: "/p/karate" },
  runtimes: [{ type: "JAVA", versionConstraint: "21" } as ProjectManifest["runtimes"][number]],
  buildTools: [{ type: "MAVEN", wrapperAvailable: false } as ProjectManifest["buildTools"][number]],
  frameworks: [{ id: "karate", displayName: "Karate", capabilities: [], vocabulary, selectors: [], skippedLabels: ["@ignore"] }],
  testCatalog: {
    containers: [
      { id: "auth-examples.feature", frameworkId: "karate", name: "Examples", path: "auth-examples.feature", vocabulary, labels: ["@api", "@ignore"], tests: [{ id: "auth-examples.feature:9", name: "Basic", path: "auth-examples.feature", line: 9, labels: [] }] },
      { id: "auth.feature", frameworkId: "karate", name: "Auth", path: "auth.feature", vocabulary, labels: ["@api"], tests: [{ id: "auth.feature:8", name: "Token", path: "auth.feature", line: 8, labels: ["@smoke"] }] },
    ],
    labels: ["@api", "@ignore", "@smoke"],
    selectors: [],
    testCount: 2,
  },
  environments: [],
  executionProfiles: [],
  inspectionStatus: "INSPECTED",
};

const planner = new ExecutionPlanner();

function skippedCheck(selection: Parameters<ExecutionPlanner["createPlan"]>[1]["selection"]) {
  const plan = planner.createPlan(project, { projectId: "k", selection });
  return { status: plan.status, check: plan.readiness.find((item) => item.id === "skipped-labels") };
}

test("selecting only @ignore scenarios blocks the plan with an explanation", () => {
  const { status, check } = skippedCheck({ type: "TESTS", testIds: ["auth-examples.feature:9"] });
  assert.equal(status, "BLOCKED");
  assert.equal(check?.status, "BLOCKED");
  assert.match(check?.message ?? "", /tagged @ignore, which Karate never runs/);
});

test("a mix warns, and selections without skipped tests have no check", () => {
  assert.equal(skippedCheck({ type: "LABELS", labels: ["@api"], labelMatch: "ANY" }).check?.status, "WARNING");
  assert.equal(skippedCheck({ type: "CONTAINER", containerId: "auth.feature" }).check, undefined);
});

test("chosen Examples rows become one planned run each, keeping the scenario id", () => {
  const plan = planner.createPlan(project, {
    projectId: "k",
    selection: { type: "TESTS", testIds: ["auth.feature:8"], exampleLines: { "auth.feature:8": [15, 14, 14, 3] } },
  });

  assert.deepEqual(plan.selectedTests.map((test) => [test.id, test.line, test.name]), [
    ["auth.feature:8", 14, "Token · row 14"],
    ["auth.feature:8", 15, "Token · row 15"],
  ]);
  assert.equal(plan.testCount, 2);
});

test("CI-only projects cannot be executed from Qualnexa", () => {
  const ciOnly = { ...project, source: { type: "CI" as const, location: "ci://web" } };
  const plan = planner.createPlan(ciOnly, { projectId: "k", selection: { type: "ALL" } });
  assert.equal(plan.status, "BLOCKED");
  assert.match(plan.readiness.find((check) => check.id === "ci-only")?.message ?? "", /published from CI/);
});
