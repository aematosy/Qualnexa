import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { createExecutionService, createInspectionService } from "../../composition.js";
import type { ExecutionPlan, SelectedTest } from "../../core/execution/model.js";
import type { ProjectManifest } from "../../core/project/model.js";
import { JavaResultLinker } from "../../results/catalog-links/java-result-linker.js";
import { JsResultLinker } from "../../results/catalog-links/js-result-linker.js";
import { CommandExecutionRecipeProvider } from "../execution/commands/command-execution.js";
import { GradleBuildCommandAdapter } from "../execution/gradle/gradle-build-command-adapter.js";
import { JavaSelectionStrategy } from "../execution/java/java-selection-strategy.js";
import { NodeExecutionRecipeProvider } from "../execution/node/node-execution-recipe-provider.js";
import { cypressEnvironments } from "./js-framework-adapter.js";
import { parseJavaTests } from "./java-test-parser.js";
import { parseJsTests } from "./js-test-parser.js";

let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "qualnexa-any-")); });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

const write = (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
};
const inspect = () => createInspectionService().inspect("any", { type: "LOCAL_PATH", location: folder });
const packages = (names: string[], more: object = {}) => JSON.stringify({ devDependencies: Object.fromEntries(names.map((name) => [name, "1"])), ...more });

function planOf(project: ProjectManifest, type: ExecutionPlan["selection"]["type"], chosen: (name: string) => boolean = () => true, environment?: string): ExecutionPlan {
  const selectedTests: SelectedTest[] = project.testCatalog.containers.flatMap((container) => container.tests.filter((item) => chosen(item.name)).map((item) => ({ ...item, containerId: container.id, containerName: container.name, containerType: "x" })));
  return { selection: { type }, selectedTests, environment } as unknown as ExecutionPlan;
}

const SPEC = `
// it('not a test', () => {})
describe('Login', { tags: ['@smoke', '@web'] }, () => {
  context('with errors', () => {
    it('shows "why"', { tags: '@negative' }, () => {})
  })
  it.skip(\`works\`, () => {})
  names.forEach((name) => it(\`has \${name}\`, () => {}))
})`;

test("a describe/it file gives each test with its groups and its tags", () => {
  assert.deepEqual(parseJsTests(SPEC, "a.cy.ts"), [
    { id: "a.cy.ts:5", name: 'Login › with errors › shows "why"', path: "a.cy.ts", line: 5, labels: ["@smoke", "@web", "@negative"] },
    { id: "a.cy.ts:7", name: "Login › works", path: "a.cy.ts", line: 7, labels: ["@smoke", "@web"] },
  ]);
});

test("Cypress: the chosen tests, the environment of the project and its support file", async () => {
  write({
    "package.json": packages(["cypress"], { scripts: { "test:ci": "cypress run --env envName=ci" } }),
    "cypress.config.ts": "const environments: Record<string, X> = { qa: { url: 'a', deep: { b: 1 } }, 'pre-prod': {} }\nexport default { e2e: { supportFile: 'cypress/support/mine.ts' } }",
    "cypress/e2e/login.cy.ts": SPEC,
    "cypress/support/mine.ts": "",
  });
  assert.deepEqual(await cypressEnvironments(folder), { variable: "envName", names: ["ci", "qa", "pre-prod"] });
  const project = await inspect();
  assert.deepEqual([project.frameworks[0]?.id, project.testCatalog.testCount, project.inspectionStatus], ["cypress", 2, "INSPECTED"]);

  const reports = join(folder, "reports");
  const { arguments: args, environment } = await new NodeExecutionRecipeProvider().createInvocation(project, planOf(project, "TESTS", (name) => name.endsWith("works"), "qa"), { reportsDirectory: reports });
  assert.equal(args[0], "node");
  const request = JSON.parse(environment?.QUALNEXA_CYPRESS ?? "") as { options: { spec: string; env: object }; tests: object; support: string };
  assert.deepEqual([request.options.spec, request.options.env, request.tests, request.support], ["cypress/e2e/login.cy.ts", { envName: "qa" }, { "cypress/e2e/login.cy.ts": ["Login › works"] }, join(folder, "cypress/support/mine.ts")]);
});

test("WebdriverIO with Appium: its configuration files are the environments", async () => {
  write({ "package.json": packages(["@wdio/cli", "@wdio/appium-service"]), "wdio.shared.conf.ts": "", "wdio.android.conf.ts": "", "wdio.ios.conf.ts": "", "test/specs/a.ts": SPEC });
  const project = await inspect();
  assert.equal(project.frameworks[0]?.displayName, "Appium (WebdriverIO)");
  assert.deepEqual(project.environments.map((item) => item.id), ["android", "ios"]);
  const { arguments: args } = await new NodeExecutionRecipeProvider().createInvocation(project, planOf(project, "TESTS", (name) => name.endsWith("works"), "ios"));
  assert.deepEqual(args, ["wdio", "run", "wdio.ios.conf.ts", "--spec", "test/specs/a.ts", "--mochaOpts.grep", "^(Login works)$"]);
});

test("tests of two tools are not mixed in a run", async () => {
  write({ "package.json": packages(["cypress", "@playwright/test"]), "cypress/e2e/a.cy.ts": SPEC, "tests/b.spec.ts": "test('one', () => {})" });
  const project = await inspect();
  await assert.rejects(new NodeExecutionRecipeProvider().createInvocation(project, planOf(project, "ALL")), /several tools/);
  const { arguments: args } = await new NodeExecutionRecipeProvider().createInvocation(project, planOf(project, "TESTS", (name) => name === "one"));
  assert.deepEqual(args, ["playwright", "test", "tests/b.spec.ts:1"]);
});

const JAVA = `package com.example;
/** Don't read @Test here. */
@Tag("web")
class LoginTest {
  // a lone " quote
  @Test @DisplayName("Entra con \\"clave\\"") void enters() { String text = """
      class Fake { @Test void no() {} }
      """; }
  @ParameterizedTest(name = "{0}") @ValueSource(strings = {"a", "b"}) @Tag("smoke")
  void rows(String value) {}
  @Nested class Errors { @Test void wrong() {} }
  void helper() {}
}
abstract class Base { @Test void inherited() {} }`;

test("a Java class gives its tests, also the ones inside another class", () => {
  assert.deepEqual(parseJavaTests(JAVA, "src/test/java/com/example/LoginTest.java").map(({ id, name, line, labels }) => [id.split("#")[1], name, line, labels]), [
    ["enters", 'Entra con "clave"', 6, ["@web"]],
    ["rows", "rows", 10, ["@web", "@smoke"]],
    ["Errors$wrong", "Errors › wrong", 11, ["@web"]],
  ]);
  assert.deepEqual(parseJavaTests('class A { @Test(groups = {"one", "two"}) public void b() {} }', "A.java")[0]?.labels, ["@one", "@two"]);
  assert.deepEqual(parseJavaTests("class A { @Test fun `with spaces`() {} }", "A.kt")[0]?.id, "A.kt#with spaces");
});

test("REST Assured, Selenium and Appium in Java are shown by name and run by class and method", async () => {
  write({ "pom.xml": "<artifactId>rest-assured</artifactId><artifactId>junit-jupiter</artifactId>", "src/test/java/com/example/LoginTest.java": JAVA, "src/test/java/com/example/PayIT.java": "class PayIT { @Test void pays() {} }" });
  const project = await inspect();
  assert.deepEqual([project.frameworks[0]?.id, project.frameworks[0]?.displayName, project.testCatalog.testCount], ["junit", "REST Assured (JUnit 5)", 4]);

  const strategy = new JavaSelectionStrategy("junit");
  const plan = planOf(project, "TESTS", (name) => name !== "rows");
  assert.deepEqual((await strategy.resolve(folder, plan, plan.selectedTests))?.testClassFilter, ["com.example.LoginTest#enters", "com.example.LoginTest$Errors#wrong", "com.example.PayIT#pays"]);

  // Failsafe runs the integration tests, and only them.
  write({ "pom.xml": "<artifactId>maven-failsafe-plugin</artifactId><goal>integration-test</goal>" });
  const split = await strategy.resolve(folder, plan, plan.selectedTests);
  assert.deepEqual([split?.testClassFilter?.length, split?.properties["it.test"]], [2, "com.example.PayIT#pays"]);

  const gradle = new GradleBuildCommandAdapter().createProcessSpecification({ source: { location: folder }, buildTools: [] } as unknown as ProjectManifest, { tasks: ["test"], properties: {}, arguments: [], testClassFilter: ["com.example.A#one+two", "Runner"] });
  assert.deepEqual(gradle.arguments.slice(3), ["--tests", "*com.example.A.one", "--tests", "*com.example.A.two", "--tests", "*Runner"]);
});

test("Cucumber without Serenity has its own scenarios", async () => {
  write({ "build.gradle": "testImplementation 'io.cucumber:cucumber-java:7'\nimplementation 'org.seleniumhq.selenium:selenium-java:4'", "src/test/resources/a.feature": "Feature: A\n  Scenario: one\n", "src/test/java/RunnerTest.java": "class RunnerTest { @Test void x() {} }" });
  const project = await inspect();
  assert.deepEqual(project.frameworks.map((item) => [item.id, item.displayName]), [["cucumber", "Selenium (Cucumber)"]]);
  assert.equal(project.testCatalog.testCount, 1);
});

test("any other project runs with its own commands, and only with them", async () => {
  write({ "package.json": JSON.stringify({ scripts: { "test:api": "x", test: "node --test", build: "y", "test:watch": "z" } }) });
  const project = await inspect();
  assert.deepEqual([project.inspectionStatus, project.testCatalog.containers[0]?.tests.map((item) => item.id)], ["INSPECTED", ["npm run test", "npm run test:api"]]);

  const recipe = new CommandExecutionRecipeProvider();
  assert.deepEqual((await recipe.createInvocation(project, planOf(project, "ALL"))).arguments, ["npm", "run", "test"]);
  const invented = { selection: { type: "TESTS" }, selectedTests: [{ id: "rm -rf x" }] } as unknown as ExecutionPlan;
  assert.throws(() => recipe.createInvocation(project, invented), /no longer has/);
  assert.equal(createExecutionService().assessSelection(project, planOf(project, "TESTS"))?.status, "BLOCKED");
});

test("each ecosystem without an adapter is recognised by its files", async () => {
  const cases: [Record<string, string>, string][] = [
    [{ "go.mod": "" }, "go test -v ./..."],
    [{ "Shop.sln": "" }, "dotnet test"],
    [{ Gemfile: "", "spec/a_spec.rb": "" }, "bundle exec rspec"],
    [{ "suites/a.robot": "*** Test Cases ***\nOne\n    Log    x\n" }, "python -m robot --outputdir {reports}/robot --xunit {reports}/robot-junit.xml ."],
  ];
  for (const [files, command] of cases) {
    rmSync(folder, { recursive: true, force: true });
    write(files);
    const project = await inspect();
    assert.deepEqual([project.inspectionStatus, project.testCatalog.containers[0]?.tests[0]?.id], ["INSPECTED", command]);
  }
});

test("a folder without tests is still refused", async () => {
  write({ "package.json": JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }) });
  assert.equal((await inspect()).inspectionStatus, "UNSUPPORTED");
});

const candidate = (id: string, name: string) => ({ id, name, path: id.split(/[#:]/)[0] ?? "" }) as unknown as SelectedTest;

test("results are linked to the test of the catalog", () => {
  const java = new JavaResultLinker();
  const classes = [candidate("src/test/java/com/x/A.java#one", "Un título"), candidate("src/test/java/com/x/A.java#In$one", "In › one")];
  const linked = (suite: string, name: string) => java.link({ suite, name } as never, classes)?.id.split("#")[1];
  assert.deepEqual([linked("com.x.A", "one"), linked("com.x.A", "one(int)[2]"), linked("com.x.A", "Un título"), linked("com.x.A$In", "one()"), linked("com.y.A", "one")], ["one", "one", "one", "In$one", undefined]);

  const js = new JsResultLinker();
  const specs = [candidate("src/a.test.ts:1", "A › works"), candidate("src/a.test.ts:2", "B › works")];
  assert.equal(js.link({ suite: "src/a.test.ts", name: "B > works" } as never, specs)?.id, "src/a.test.ts:2");
  assert.equal(js.link({ suite: "src/a.test.ts", name: "works" } as never, specs), undefined);
});
