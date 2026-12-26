import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import type { PreparationContext } from "../../core/execution/contracts.js";
import type { ExecutionPlan, ProcessSpecification } from "../../core/execution/model.js";
import type { ProjectManifest } from "../../core/project/model.js";
import { JavaRuntimeDetector } from "../runtimes/java-runtime-detector.js";
import { PythonRuntimeDetector } from "../runtimes/python-runtime-detector.js";
import { JavaEnvironmentPreparer } from "./java-environment-preparer.js";
import { NodeEnvironmentPreparer } from "./node-environment-preparer.js";
import { browsersOf } from "./playwright-browsers.js";
import { pythonFor, PythonEnvironmentPreparer } from "./python-environment-preparer.js";

let folder: string;
let steps: ProcessSpecification[];
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "qualnexa-prepare-")); steps = []; });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

const context = (customCommand = false): PreparationContext => ({
  log: () => undefined, signal: new AbortController().signal, customCommand,
  run: (step) => { steps.push(step); return Promise.resolve(); },
});
const plan = {} as ExecutionPlan;
const project = (framework: string, tool: string): ProjectManifest => ({
  source: { type: "LOCAL_PATH", location: folder }, runtimes: [], buildTools: [{ type: tool, wrapperAvailable: false }], frameworks: [{ id: framework }],
}) as unknown as ProjectManifest;
const commands = () => steps.map((step) => [step.executable, ...step.arguments].join(" "));

test("a Playwright project without dependencies gets them, and its browsers", async () => {
  writeFileSync(join(folder, "playwright.config.ts"), 'projects: [{ use: devices["Desktop Firefox"] }]');
  await new NodeEnvironmentPreparer().prepare(project("playwright", "NPM"), plan, context());
  assert.deepEqual(commands(), [
    "npm install --no-save --include=dev --no-audit --no-fund",
    "npx --no-install playwright install chromium firefox",
  ]);
});

test("dependencies that are already there are not installed again", async () => {
  mkdirSync(join(folder, "node_modules", ".bin"), { recursive: true });
  for (const name of ["playwright", "playwright.cmd"]) writeFileSync(join(folder, "node_modules", ".bin", name), "");
  await new NodeEnvironmentPreparer().prepare(project("playwright", "NPM"), plan, context());
  assert.deepEqual(commands(), ["npx --no-install playwright install chromium"]);
});

test("with a command of the user, its dependencies are left alone", async () => {
  await new NodeEnvironmentPreparer().prepare(project("playwright", "NPM"), plan, context(true));
  assert.equal(await new PythonEnvironmentPreparer().prepare(project("pytest", "PIP"), plan, context(true)), undefined);
  assert.deepEqual(steps, []);
});

test("each preparer only touches the projects of its ecosystem", async () => {
  assert.equal(await new NodeEnvironmentPreparer().prepare(project("karate", "MAVEN"), plan, context()), undefined);
  assert.equal(await new PythonEnvironmentPreparer().prepare(project("karate", "MAVEN"), plan, context()), undefined);
  assert.equal((await new JavaEnvironmentPreparer().prepare(project("pytest", "PIP"), plan, context()))?.executable, undefined);
  assert.deepEqual(readdirSync(folder), []);
});

test("Chromium is enough when the configuration names no browser", async () => {
  assert.deepEqual(await browsersOf(folder, ["playwright.config.ts"]), ["chromium"]);
});

const inspect = (detector: JavaRuntimeDetector | PythonRuntimeDetector) => detector.detect({ root: folder });

test("reads the Java of a property and of the compiler plugin", async () => {
  writeFileSync(join(folder, "pom.xml"), "<properties><jdk.version>17</jdk.version><maven.compiler.release>${jdk.version}</maven.compiler.release></properties>");
  assert.equal((await inspect(new JavaRuntimeDetector()))[0]?.versionConstraint, "17");
  writeFileSync(join(folder, "pom.xml"), "<plugin><artifactId>maven-compiler-plugin</artifactId><configuration><release>21</release></configuration></plugin>");
  assert.equal((await inspect(new JavaRuntimeDetector()))[0]?.versionConstraint, "21");
});

test("a project that names no version is still Java, or Python", async () => {
  assert.deepEqual(await inspect(new JavaRuntimeDetector()), []);
  writeFileSync(join(folder, "pom.xml"), "<project/>");
  writeFileSync(join(folder, "conftest.py"), "");
  assert.equal((await inspect(new JavaRuntimeDetector()))[0]?.versionConstraint, "unspecified");
  assert.equal((await inspect(new PythonRuntimeDetector()))[0]?.type, "PYTHON");
});

test("uses the usual Python unless the project does not accept it", () => {
  assert.deepEqual(pythonFor(), ["--python", "3.13"]);
  assert.deepEqual(pythonFor(">=3.9"), ["--python", "3.13"]);
  assert.deepEqual(pythonFor("^3.9"), ["--python", "3.13"]);
  assert.deepEqual(pythonFor(">=3.9,<3.12"), ["--python", ">=3.9.0,<3.12.0"]);
  assert.deepEqual(pythonFor("3.11"), ["--python", ">=3.11.0,<3.12.0"]);
  assert.deepEqual(pythonFor("~=3.11"), ["--python", "3.13"]);
  assert.deepEqual(pythonFor("~=3.11.2"), ["--python", ">=3.11.2,<3.12.0"]);
  assert.deepEqual(pythonFor("pypy"), []);
});

test("reads the Python of a Poetry project", async () => {
  writeFileSync(join(folder, "pyproject.toml"), '[tool.poetry]\nname = "x"\n[tool.poetry.dependencies]\npython = "^3.10"\nhttpx = "*"\n');
  assert.equal((await inspect(new PythonRuntimeDetector()))[0]?.versionConstraint, "^3.10");
});
