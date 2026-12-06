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

let current: ReturnType<typeof useTempDatabase> | undefined;
let dataDir: string;
const previousDataDir = process.env.QUALNEXA_DATA_DIR;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "qualnexa-ingest-"));
  process.env.QUALNEXA_DATA_DIR = dataDir;
});

afterEach(() => {
  resetExecutionMemory();
  resetLogMemory();
  current?.dispose();
  current = undefined;
  rmSync(dataDir, { recursive: true, force: true });
  if (previousDataDir === undefined) delete process.env.QUALNEXA_DATA_DIR;
  else process.env.QUALNEXA_DATA_DIR = previousDataDir;
});

const vocabulary = { container: "Spec", test: "Test", label: "Tag" };

function playwrightProject(): ProjectManifest {
  return saveProject({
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
  current = useTempDatabase();
  playwrightProject();
  const triaged: string[] = [];
  const service = new IngestionService([new PlaywrightResultLinker()], { startExecutionTriage: (id) => { triaged.push(id); return { id: "analysis-1", status: "RUNNING" }; } });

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

  const job = getExecutionJob(executionId);
  assert.deepEqual([job?.trigger, job?.environment, job?.ci?.branch, job?.ci?.provider, job?.durationMs], ["CI", "staging", "main", "github", 120_000]);
  assert.deepEqual(job?.result?.tests.map((item) => [item.name, item.catalogTestId, item.tags]), [
    ["adds items", "tests/cart.spec.ts:7", ["@smoke"]],
    ["rejects empty cart", "tests/cart.spec.ts:12", []],
  ]);
  assert.deepEqual(job?.artifacts.map((artifact) => artifact.name), ["playwright-report.zip"]);
  assert.match(readLogEntries(executionId, 0, 50).entries.map((entry) => entry.text).join("\n"), /Published from GitHub Actions \(main @ abc1234\), build 42/);

  // Filters by branch and environment.
  assert.equal(listExecutions({ branch: "main" }, 10).items.length, 1);
  assert.equal(listExecutions({ branch: "develop" }, 10).items.length, 0);
  assert.equal(listExecutions({ environment: "staging" }, 10).items[0]?.ci?.buildNumber, "42");

  // Same external id: the existing execution, nothing new.
  assert.equal(service.existing("web", "gh-1-1")?.id, executionId);
});

test("empty or unreadable publications end in ERROR; no result files are rejected", async () => {
  current = useTempDatabase();
  playwrightProject();
  const service = new IngestionService();

  const empty = await service.allocate();
  writeFileSync(join(empty.directory, "empty.xml"), "<testsuite name=\"x\" tests=\"0\"></testsuite>");
  const outcome = await service.complete("web", empty.executionId, { ciProvider: "gitlab" });
  assert.deepEqual([outcome.status, outcome.error], ["ERROR", "The published reports contain no tests."]);

  const none = await service.allocate();
  writeFileSync(join(none.directory, "notes.txt"), "hello");
  await assert.rejects(service.complete("web", none.executionId, { ciProvider: "other" }), IngestionError);
  assert.equal(getExecutionJob(none.executionId), undefined);
});
