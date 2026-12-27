import assert from "node:assert/strict";

import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  afterEach,
  beforeEach,
  test,
} from "node:test";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import {
  getExecutionJob,
  listExecutions,
  resetExecutionMemory,
} from "../execution/execution-store.js";

import {
  readLogEntries,
  resetLogMemory,
} from "../execution/execution-log-store.js";

import {
  saveProject,
} from "../project/project-store.js";

import type {
  ProjectManifest,
} from "../project/model.js";

import {
  PlaywrightResultLinker,
} from "../../results/catalog-links/playwright-result-linker.js";

import {
  IngestionError,
  IngestionService,
} from "./ingestion-service.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
let dataDir: string;
const previousDataDir = process.env.QUALNEXA_DATA_DIR;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "qualnexa-ingest-"));
  process.env.QUALNEXA_DATA_DIR = dataDir;
});

afterEach(async () => {
  resetExecutionMemory();
  resetLogMemory();
  await current?.dispose();
  current = undefined;
  rmSync(dataDir, { recursive: true, force: true });
  if (previousDataDir === undefined) delete process.env.QUALNEXA_DATA_DIR;
  else process.env.QUALNEXA_DATA_DIR = previousDataDir;
});

const vocabulary = { container: "Spec", test: "Test", label: "Tag" };

function playwrightProject(): Promise<ProjectManifest> {
  return saveProject(INITIAL_WORKSPACE, {
    id: "web", name: "checkout-web", source: { type: "LOCAL_PATH", location: "/projects/web" },
    runtimes: [], buildTools: [],
    frameworks: [{ id: "playwright", displayName: "Playwright", capabilities: [], vocabulary, selectors: [] }],
    testCatalog: {
      containers: [{ id: "tests/cart.spec.ts", frameworkId: "playwright", name: "tests/cart.spec.ts", path: "tests/cart.spec.ts", vocabulary, labels: [], tests: [
        { id: "tests/cart.spec.ts:7", name: "adds items", path: "tests/cart.spec.ts", line: 7, labels: ["@smoke"] },
        { id: "tests/cart.spec.ts:12", name: "rejects empty cart", path: "tests/cart.spec.ts", line: 12, labels: [] },
      ] }],
      labels: ["@smoke"], selectors: [], testCount: 2,
    },
    environments: [], executionProfiles: [], inspectionStatus: "INSPECTED",
  });
}

const JUNIT = `<?xml version="1.0"?>
<testsuites><testsuite name="cart.spec.ts" tests="2" failures="1" errors="0" skipped="0" time="1.5">
<testcase classname="cart.spec.ts" name="adds items" time="0.5"/>
<testcase classname="cart.spec.ts" name="rejects empty cart" time="1.0"><failure message="expect(received).toBe(expected)">Expected: 1 Received: 0</failure></testcase>
</testsuite></testsuites>`;

test("a published JUnit becomes a FAILED CI execution, linked to the catalog, with its origin", async () => {
  current = await useTempDatabase();
  await playwrightProject();
  const triaged: string[] = [];
  const service = new IngestionService([new PlaywrightResultLinker()], { startExecutionTriage: async (_workspace, id) => { triaged.push(id); return { id: "analysis-1", status: "RUNNING" }; } });

  const { executionId, directory } = await service.allocate();
  writeFileSync(join(directory, "results.xml"), JUNIT);
  writeFileSync(join(directory, "playwright-report.zip"), "zip");

  const outcome = await service.complete("web", executionId, {
    ciProvider: "github", branch: "main", commit: "abc1234def", environment: "staging",
    pipelineUrl: "https://github.com/acme/web/actions/runs/1", buildNumber: "42", externalId: "gh-1-1",
    startedAt: "2026-12-06T10:00:00.000Z", finishedAt: "2026-12-06T10:02:00.000Z", analyze: true,
  });

  assert.deepEqual([outcome.status, outcome.duplicate, outcome.tests?.total, outcome.tests?.failed, outcome.url], ["FAILED", false, 2, 1, `/#/reports/${executionId}`]);
  assert.deepEqual(outcome.analysis, { id: "analysis-1", status: "RUNNING" });
  assert.deepEqual(triaged, [executionId]);

  const job = await getExecutionJob(INITIAL_WORKSPACE, executionId);
  assert.deepEqual([job?.trigger, job?.environment, job?.ci?.branch, job?.ci?.provider, job?.durationMs], ["CI", "staging", "main", "github", 120_000]);
  assert.deepEqual(job?.result?.tests.map((item) => [item.name, item.catalogTestId, item.tags]), [
    ["adds items", "tests/cart.spec.ts:7", ["@smoke"]],
    ["rejects empty cart", "tests/cart.spec.ts:12", []],
  ]);
  assert.deepEqual(job?.artifacts.map((artifact) => artifact.name), ["playwright-report.zip"]);
  assert.match((await readLogEntries(executionId, 0, 50)).entries.map((entry) => entry.text).join("\n"), /Published from GitHub Actions \(main @ abc1234\), build 42/);

  // Filters by branch and environment.
  assert.equal((await listExecutions(INITIAL_WORKSPACE, { branch: "main" }, 10)).items.length, 1);
  assert.equal((await listExecutions(INITIAL_WORKSPACE, { branch: "develop" }, 10)).items.length, 0);
  assert.equal((await listExecutions(INITIAL_WORKSPACE, { environment: "staging" }, 10)).items[0]?.ci?.buildNumber, "42");

  // Same external id: the existing execution, nothing new.
  assert.equal((await service.existing("web", "gh-1-1"))?.id, executionId);
});

test("publications without tests end in NO_RESULTS, unreadable ones in ERROR; no result files are rejected", async () => {
  current = await useTempDatabase();
  await playwrightProject();
  const service = new IngestionService();

  const empty = await service.allocate();
  writeFileSync(join(empty.directory, "empty.xml"), "<testsuite name=\"x\" tests=\"0\"></testsuite>");
  const outcome = await service.complete("web", empty.executionId, { ciProvider: "gitlab" });
  assert.deepEqual([outcome.status, outcome.error], ["NO_RESULTS", "The published reports contain no tests."]);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, empty.executionId))?.lifecycleStatus, "COMPLETED");

  const broken = await service.allocate();
  writeFileSync(join(broken.directory, "broken.xml"), "<html></html>");
  assert.equal((await service.complete("web", broken.executionId, { ciProvider: "gitlab" })).status, "ERROR");

  const textOnly = await service.allocate();
  writeFileSync(join(textOnly.directory, "junit.xml"), "<testsuite name=\"x\"><testcase name=\"t\"><failure>expected 1</failure></testcase></testsuite>");
  assert.equal((await service.complete("web", textOnly.executionId, { ciProvider: "gitlab" })).status, "FAILED");

  const skipped = await service.allocate();
  writeFileSync(join(skipped.directory, "junit.xml"), "<testsuite name=\"x\"><testcase name=\"t\"><skipped/></testcase></testsuite>");
  const nothingRan = await service.complete("web", skipped.executionId, { ciProvider: "gitlab" });
  assert.deepEqual([nothingRan.status, nothingRan.error], ["NO_RESULTS", "All 1 test(s) were skipped, so nothing was verified."]);

  const partial = await service.allocate();
  writeFileSync(join(partial.directory, "good.xml"), "<testsuite name=\"x\"><testcase name=\"t\"/></testsuite>");
  writeFileSync(join(partial.directory, "cut.xml"), "<testsuite name=\"x\"><testcase name=\"t\"/>");
  const damaged = await service.complete("web", partial.executionId, { ciProvider: "gitlab" });
  assert.equal(damaged.status, "ERROR");
  assert.match(damaged.error ?? "", /cut\.xml/);
  assert.match((await readLogEntries(partial.executionId, 0, 50)).entries.map((entry) => entry.text).join("\n"), /Damaged result file cut\.xml/);

  const none = await service.allocate();
  writeFileSync(join(none.directory, "notes.txt"), "hello");
  await assert.rejects(service.complete("web", none.executionId, { ciProvider: "other" }), IngestionError);
  assert.equal(await getExecutionJob(INITIAL_WORKSPACE, none.executionId), undefined);
});

const CUCUMBER = JSON.stringify([
  {
    uri: "classpath:features/login.feature", name: "Login", elements: [
      { type: "background", name: "", steps: [{ keyword: "Given ", name: "the login page", result: { status: "passed", duration: 1_000_000 } }] },
      { type: "scenario", id: "login;valid", name: "Valid user", line: 6, tags: [{ name: "@smoke" }], steps: [{ keyword: "When ", name: "I sign in", result: { status: "passed", duration: 2_000_000 } }] },
      { type: "scenario", id: "login;invalid", name: "Invalid password", line: 10, steps: [
        { keyword: "When ", name: "I sign in with a wrong password", result: { status: "failed", duration: 3_000_000, error_message: "java.lang.AssertionError: expected error banner\n\tat Steps.java:12" } },
        { keyword: "Then ", name: "I see an error", result: { status: "skipped" } },
      ] },
    ],
  },
  {
    uri: "features/cart.feature", name: "Cart", elements: [
      { type: "scenario", name: "Add to cart", line: 3, steps: [{ keyword: "Given ", name: "a missing step", result: { status: "undefined" } }] },
      { type: "scenario", name: "Remove", line: 8, steps: [{ keyword: "Given ", name: "x", result: { status: "skipped" } }] },
    ],
  },
]);

const PLAYWRIGHT_JSON = JSON.stringify({
  config: { version: "1.50.0" },
  suites: [{
    title: "tests/cart.spec.ts", file: "tests/cart.spec.ts", specs: [
      { title: "adds items", file: "tests/cart.spec.ts", line: 7, tags: ["smoke"], tests: [{ projectName: "chromium", status: "expected", results: [{ status: "passed", duration: 500 }] }] },
      { title: "rejects empty cart", file: "tests/cart.spec.ts", line: 12, tests: [{ projectName: "chromium", status: "unexpected", results: [{ status: "failed", duration: 900, error: { message: "\u001b[31mError: expect(received).toBe(expected)\u001b[39m\nExpected: 1", stack: "Error: at cart.spec.ts:14" } }] }] },
    ],
    suites: [{ title: "checkout", file: "tests/cart.spec.ts", specs: [
      { title: "pays", file: "tests/cart.spec.ts", line: 20, tests: [{ projectName: "chromium", status: "flaky", results: [{ status: "failed", duration: 100 }, { status: "passed", duration: 120 }] }] },
      { title: "refunds", file: "tests/cart.spec.ts", line: 25, tests: [{ projectName: "chromium", status: "skipped", results: [] }] },
    ] }],
  }],
  stats: {},
});

test("Cucumber JSON: one test per scenario, failing and undefined steps fail, backgrounds included", async () => {
  current = await useTempDatabase();
  await playwrightProject();
  const service = new IngestionService();
  const { executionId, directory } = await service.allocate();
  writeFileSync(join(directory, "cucumber.json"), CUCUMBER);

  const outcome = await service.complete("web", executionId, { ciProvider: "jenkins", framework: "cucumber" });
  assert.equal(outcome.status, "FAILED");
  assert.deepEqual(outcome.tests, { total: 4, passed: 1, failed: 2, skipped: 1, flaky: 0 });

  const tests = (await getExecutionJob(INITIAL_WORKSPACE, executionId))?.result?.tests ?? [];
  const invalid = tests.find((item) => item.name === "Invalid password");
  assert.equal(invalid?.suite, "Login");
  assert.equal(invalid?.failureMessage, "java.lang.AssertionError: expected error banner");
  assert.deepEqual(invalid?.steps?.map((step) => [step.keyword, step.status]), [["Given", "PASSED"], ["When", "FAILED"], ["Then", "SKIPPED"]]);
  assert.equal(tests.find((item) => item.name === "Add to cart")?.failureMessage, "Undefined step: Given a missing step");
  assert.deepEqual(tests.find((item) => item.name === "Valid user")?.tags, ["@smoke"]);
  assert.equal(tests.find((item) => item.name === "Valid user")?.durationMs, 3);
});

test("Playwright JSON: statuses, flaky retries, describe titles and catalog links by spec", async () => {
  current = await useTempDatabase();
  await playwrightProject();
  const service = new IngestionService([new PlaywrightResultLinker()]);
  const { executionId, directory } = await service.allocate();
  writeFileSync(join(directory, "results.json"), PLAYWRIGHT_JSON);
  writeFileSync(join(directory, "package.json"), JSON.stringify({ name: "web" }));
  writeFileSync(join(directory, "abc-container.json"), "{}");

  const outcome = await service.complete("web", executionId, { ciProvider: "github" });
  assert.deepEqual(outcome.tests, { total: 4, passed: 2, failed: 1, skipped: 1, flaky: 1 });

  const tests = (await getExecutionJob(INITIAL_WORKSPACE, executionId))?.result?.tests ?? [];
  assert.deepEqual(tests.map((item) => [item.name, item.status, item.catalogTestId]), [
    ["adds items", "PASSED", "tests/cart.spec.ts:7"],
    ["rejects empty cart", "FAILED", "tests/cart.spec.ts:12"],
    ["checkout › pays", "FLAKY", undefined],
    ["checkout › refunds", "SKIPPED", undefined],
  ]);
  assert.equal(tests[1]?.failureMessage, "Error: expect(received).toBe(expected)", "ANSI colours removed");
  assert.deepEqual(tests[0]?.tags, ["@smoke"]);
  assert.equal(tests[2]?.retries, 1);

  const log = (await readLogEntries(executionId, 0, 50)).entries.map((entry) => entry.text).join("\n");
  assert.match(log, /Ignored package\.json: not a recognised report format/);
  assert.doesNotMatch(log, /abc-container/);
});

test("only unrecognised JSON files are rejected with the list of ignored files", async () => {
  current = await useTempDatabase();
  await playwrightProject();
  const service = new IngestionService();
  const { executionId, directory } = await service.allocate();
  writeFileSync(join(directory, "package.json"), "{}");
  await assert.rejects(service.complete("web", executionId, { ciProvider: "other" }), /ignored: package\.json/);
});

test("a stored publication announces the finished execution once", async () => {
  current = await useTempDatabase();
  await playwrightProject();
  const { onExecutionFinished } = await import("../execution/execution-events.js");
  const seen: string[] = [];
  const stop = onExecutionFinished((job) => { seen.push(`${job.id}:${job.status}`); });
  const service = new IngestionService();
  const { executionId, directory } = await service.allocate();
  writeFileSync(join(directory, "results.xml"), JUNIT);
  await service.complete("web", executionId, { ciProvider: "github", externalId: "once-1" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  stop();
  assert.deepEqual(seen, [`${executionId}:FAILED`]);
});
