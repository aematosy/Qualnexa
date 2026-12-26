import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

import type { ExecutionPlan, ExecutionSelection, SelectedTest } from "../../../core/execution/model.js";
import { runnersWaitForTags } from "./cucumber-runner-tags.js";
import { CucumberSelectionStrategy } from "./cucumber-selection-strategy.js";

const login = "src/test/resources/features/login.feature";

function workspace(t: TestContext, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "qualnexa-cucumber-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const runner = (options: string) => `import io.cucumber.junit.CucumberOptions;\n@CucumberOptions(\n  glue = "demo",\n  ${options}\n)\npublic class TestRunner {}\n`;
const RUNNER = "src/test/java/demo/TestRunner.java";
const pom = (tags: string) => `<project><properties><tags>${tags}</tags></properties><build><tags>\${tags}</tags></build></project>`;

test("a runner that only has a placeholder waits for the tags", async (t) => {
  assert.equal(await runnersWaitForTags(workspace(t, { [RUNNER]: runner('tags = "${tags}"'), "pom.xml": pom("") })), true);
  assert.equal(await runnersWaitForTags(workspace(t, { [RUNNER]: runner('tags = {"${tags}"}') })), true);
});

test("a real filter of the project stays in force", async (t) => {
  const real = [
    { [RUNNER]: runner('tags = "not @ignore"') },
    { [RUNNER]: runner('tags = "${tags}" + " and not @ignore"') },
    { [RUNNER]: runner('// tags = "${tags}"\n  tags = "@smoke"') },
    { [RUNNER]: runner('tags = "${tags}"'), "pom.xml": pom("@smoke") },
    { [RUNNER]: runner('tags = "${tags}"'), "src/test/java/demo/Other.java": runner('tags = "@smoke"') },
    { [RUNNER]: runner('plugin = "pretty"') },
  ];
  for (const files of real) assert.equal(await runnersWaitForTags(workspace(t, files)), false, JSON.stringify(files));
});

test("a selection without tags runs its scenarios; one with tags is left alone", async (t) => {
  const root = workspace(t, { [RUNNER]: runner('tags = "${tags}"'), "pom.xml": pom("") });
  const strategy = new CucumberSelectionStrategy("serenity");
  const selected: SelectedTest[] = [{ id: `${login}:11`, name: "s", containerId: login, containerName: login, containerType: "Feature", path: login, line: 11, labels: [] }];
  const resolve = async (selection: ExecutionSelection) =>
    (await strategy.resolve(root, { selection } as ExecutionPlan, selected))?.properties;
  const every = { "cucumber.filter.tags": "not @qualnexa-none" };

  assert.deepEqual(await resolve({ type: "ALL" }), every);
  assert.deepEqual(await resolve({ type: "CONTAINER", containerId: login }), { "cucumber.features": login, ...every });
  assert.deepEqual(await resolve({ type: "TESTS", testIds: [] }), { "cucumber.features": `${login}:11`, ...every });
  assert.equal(await resolve({ type: "LABELS", labels: ["@Login"] }), undefined);
  assert.deepEqual(await resolve({ type: "LABELS", labels: ["@Login"], containerId: login }), { "cucumber.features": login });
});
