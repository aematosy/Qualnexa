import assert from "node:assert/strict";

import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  dirname,
  join,
} from "node:path";

import {
  after,
  test,
} from "node:test";

import type {
  ExecutionPlan,
  ExecutionSelection,
  SelectedTest,
} from "../../../core/execution/model.js";

import type {
  ExecutionProfileDescriptor,
  ProjectManifest,
} from "../../../core/project/model.js";

import {
  MavenExecutionRecipeProvider,
} from "./maven-execution-recipe-provider.js";

import {
  KarateSelectionStrategy,
} from "../karate/karate-selection-strategy.js";

import {
  CucumberSelectionStrategy,
} from "../cucumber/cucumber-selection-strategy.js";

const provider =
  new MavenExecutionRecipeProvider([
    new KarateSelectionStrategy(),
    new CucumberSelectionStrategy("serenity"),
    new CucumberSelectionStrategy("cucumber"),
  ]);

// Karate needs its JUnit runners on disk to pick the -Dtest filter.
const karateRoot =
  mkdtempSync(join(tmpdir(), "qualnexa-karate-"));

for (const [name, path] of [["ApiKarateTest", "features/api"], ["UiKarateTest", "features/ui"]] as const) {
  const file = join(karateRoot, "src/test/java/demo", `${name}.java`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `class ${name} { Karate x() { return Karate.run("classpath:${path}"); } }`);
}

const serenityRoot =
  mkdtempSync(join(tmpdir(), "qualnexa-serenity-"));

after(() => {
  rmSync(karateRoot, { recursive: true, force: true });
  rmSync(serenityRoot, { recursive: true, force: true });
});

function project(
  frameworkId: string,
  root: string,
  executionProfiles: ExecutionProfileDescriptor[] = [],
): ProjectManifest {
  return {
    id: "p",
    name: "P",
    source: { type: "LOCAL_PATH", location: root },
    runtimes: [],
    buildTools: [{ type: "MAVEN", wrapperAvailable: false }],
    frameworks: [{
      id: frameworkId,
      displayName: frameworkId,
      capabilities: [],
      vocabulary: { container: "Feature", test: "Scenario", label: "Tag" },
      selectors: [],
    }],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
    environments: [],
    executionProfiles,
    inspectionStatus: "INSPECTED",
  };
}

function scenario(path: string, line: number): SelectedTest {
  return { id: `${path}:${line}`, name: "s", containerId: path, containerName: path, containerType: "Feature", path, line, labels: [] };
}

function plan(selection: ExecutionSelection, selectedTests: SelectedTest[]): ExecutionPlan {
  return {
    id: "plan", projectId: "p", projectName: "P", selection, selectedTests,
    containerCount: 0, testCount: selectedTests.length, frameworks: [], runtimes: [], buildTools: [],
    readiness: [], status: "READY",
  };
}

const api = (file: string) => `src/test/resources/features/api/${file}`;
const ui = (file: string) => `src/test/resources/features/ui/${file}`;

test("Karate keeps generating the same invocations", async () => {
  const karate = project("karate", karateRoot);

  const byTag = await provider.createInvocation(karate,
    plan({ type: "LABELS", labels: ["@smoke"], labelMatch: "ANY" }, [scenario(api("auth.feature"), 8), scenario(ui("orangehrm-login.feature"), 5)]));
  assert.deepEqual(byTag.properties, { "karate.options": "--tags @smoke" });
  assert.deepEqual(byTag.testClassFilter, ["ApiKarateTest", "UiKarateTest"]);

  const byFeature = await provider.createInvocation(karate,
    plan({ type: "CONTAINER", containerId: api("create-booking.feature") }, [scenario(api("create-booking.feature"), 6)]));
  // A feature runs as its named scenarios, one path:line each.
  assert.deepEqual(byFeature.properties, { "karate.options": "classpath:features/api/create-booking.feature:6" });
  assert.deepEqual(byFeature.testClassFilter, ["ApiKarateTest"]);

  const byScenario = await provider.createInvocation(karate,
    plan({ type: "TESTS", testIds: [] }, [scenario(api("auth.feature"), 8)]));
  assert.deepEqual(byScenario.properties, { "karate.options": "classpath:features/api/auth.feature:8" });

  const byTagInFeature = await provider.createInvocation(karate,
    plan({ type: "LABELS", labels: ["@smoke"], containerId: api("auth.feature") }, [scenario(api("auth.feature"), 8)]));
  assert.deepEqual(byTagInFeature.properties, { "karate.options": "--tags @smoke classpath:features/api/auth.feature" });
});

test("Serenity combines its tag property with cucumber.features", async () => {
  const serenity = project("serenity", serenityRoot, [{
    id: "failsafe", providerId: "maven", buildToolId: "MAVEN",
    tasks: ["integration-test", "verify"], fixedArguments: [],
    parameterBindings: [{ parameterId: "labels", target: "PROPERTY", targetName: "tags" }],
  }]);
  const login = "src/test/resources/features/loginOpenCart.feature";

  const byTag = await provider.createInvocation(serenity,
    plan({ type: "LABELS", labels: ["@Login"] }, [scenario(login, 11)]));
  assert.deepEqual(byTag.properties, { tags: "@Login" });

  const byFeature = await provider.createInvocation(serenity,
    plan({ type: "CONTAINER", containerId: login }, [scenario(login, 11)]));
  assert.deepEqual(byFeature.properties, { "cucumber.features": login });
  assert.deepEqual(byFeature.tasks, ["integration-test", "verify"]);

  const byScenario = await provider.createInvocation(serenity,
    plan({ type: "TESTS", testIds: [] }, [scenario(login, 11)]));
  assert.deepEqual(byScenario.properties, { "cucumber.features": `${login}:11` });

  const byTagInFeature = await provider.createInvocation(serenity,
    plan({ type: "LABELS", labels: ["@Login"], containerId: login }, [scenario(login, 11)]));
  assert.deepEqual(byTagInFeature.properties, { tags: "@Login", "cucumber.features": login });
});

test("Serenity receives the environment as -Denvironment", async () => {
  const serenity = project("serenity", serenityRoot);
  const login = "src/test/resources/features/loginOpenCart.feature";
  const withEnvironment = { ...plan({ type: "CONTAINER", containerId: login }, [scenario(login, 11)]), environment: "ci" };

  const invocation = await provider.createInvocation(serenity, withEnvironment);

  assert.deepEqual(invocation.properties, { environment: "ci", "cucumber.features": login });
});

test("Karate runs a selection once, in the runner that covers all of it", async () => {
  const root = mkdtempSync(join(tmpdir(), "qualnexa-karate-all-"));

  try {
    for (const [name, path] of [["AllKarateTest", "features"], ["ApiKarateTest", "features/api"], ["UiKarateTest", "features/ui"]] as const) {
      const file = join(root, "src/test/java/demo", `${name}.java`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `class ${name} { Karate x() { return Karate.run("classpath:${path}"); } }`);
    }

    const karate = project("karate", root);
    const both = [scenario(api("auth.feature"), 8), scenario(ui("orangehrm-login.feature"), 5)];

    const all = await provider.createInvocation(karate, plan({ type: "ALL" }, both));
    assert.deepEqual(all.properties, {});
    assert.deepEqual(all.testClassFilter, ["AllKarateTest"]);

    const byTag = await provider.createInvocation(karate, plan({ type: "LABELS", labels: ["@smoke"], labelMatch: "ANY" }, both));
    assert.deepEqual(byTag.testClassFilter, ["AllKarateTest"]);

    const apiOnly = await provider.createInvocation(karate, plan({ type: "CONTAINER", containerId: api("auth.feature") }, [scenario(api("auth.feature"), 8)]));
    assert.deepEqual(apiOnly.testClassFilter, ["ApiKarateTest"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Karate ALL without a covering runner uses one runner per folder", async () => {
  const all = await provider.createInvocation(project("karate", karateRoot),
    plan({ type: "ALL" }, [scenario(api("auth.feature"), 8), scenario(ui("orangehrm-login.feature"), 5)]));
  assert.deepEqual(all.properties, {});
  assert.deepEqual(all.testClassFilter, ["ApiKarateTest", "UiKarateTest"]);
});

test("Serenity writes its report into the execution's reports directory", async () => {
  const invocation = await provider.createInvocation(project("serenity", serenityRoot),
    plan({ type: "ALL" }, []), { reportsDirectory: "/data/reports/job-1" });
  assert.equal(invocation.properties["serenity.outputDirectory"], join("/data/reports/job-1", "serenity"));

  const karate = await provider.createInvocation(project("karate", karateRoot), plan({ type: "ALL" }, []), { reportsDirectory: "/data/reports/job-2" });
  assert.equal(karate.properties["serenity.outputDirectory"], undefined);
});

test("Karate merges several lines of one feature into a single path", async () => {
  const rows = await provider.createInvocation(project("karate", karateRoot),
    plan({ type: "TESTS", testIds: [] }, [scenario(api("data-driven.feature"), 16), scenario(api("data-driven.feature"), 17), scenario(api("auth.feature"), 8)]));
  assert.deepEqual(rows.properties, { "karate.options": "classpath:features/api/data-driven.feature:16:17 classpath:features/api/auth.feature:8" });
});
