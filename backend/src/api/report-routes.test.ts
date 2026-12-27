import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import cookie from "@fastify/cookie";
import Fastify from "fastify";

import { AccountService } from "../core/accounts/account-service.js";
import { getExecutionJob, resetExecutionMemory } from "../core/execution/execution-store.js";
import { resetLogMemory } from "../core/execution/execution-log-store.js";
import { IngestionService } from "../core/ingestion/ingestion-service.js";
import { registerCiProject } from "../core/project/ci-project.js";
import { createReportPass, REPORT_ACCESS_MS } from "../core/reports/report-access.js";
import { closeReports } from "../core/reports/report-files.js";
import { BOOKING, BOOKING_JUNIT, karatePage, writeZip } from "../test-support/karate-report.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { installAuthGuard } from "./auth-guard.js";
import { installHostedGuard } from "./hosted-guard.js";
import { reportRoutes } from "./report-routes.js";
import { signedIn } from "../test-support/signed-in.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

let cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.reverse()) await step();
  cleanup = [];
});

async function published(files: Record<string, string | Record<string, string>>): Promise<string> {
  const database = await useTempDatabase();
  const directory = mkdtempSync(join(tmpdir(), "qualnexa-reports-"));
  const previous = process.env.QUALNEXA_DATA_DIR;
  process.env.QUALNEXA_DATA_DIR = directory;
  cleanup.push(() => {
    rmSync(directory, { recursive: true, force: true });
    if (previous === undefined) delete process.env.QUALNEXA_DATA_DIR; else process.env.QUALNEXA_DATA_DIR = previous;
  }, () => database.dispose(), () => { resetExecutionMemory(); resetLogMemory(); }, closeReports);

  const project = await registerCiProject(INITIAL_WORKSPACE, "booking");
  const service = new IngestionService([]);
  const run = await service.allocate();
  for (const [name, content] of Object.entries(files)) {
    if (typeof content === "string") writeFileSync(join(run.directory, name), content);
    else await writeZip(join(run.directory, name), content);
  }
  await service.complete(project.id, run.executionId, { framework: "karate", ciProvider: "github" });
  return run.executionId;
}

const REPORT = {
  "karate-reports/index.html": "<html><head></head><body>start</body></html>",
  "karate-reports/res/app.js": "1",
  "karate-reports/feature-html/booking.html": karatePage(BOOKING),
};

test("a published Karate report gives the tests their time, tags and steps", async () => {
  const id = await published({ "results.xml": BOOKING_JUNIT, "karate-reports.zip": REPORT });
  const job = await getExecutionJob(INITIAL_WORKSPACE, id);

  assert.deepEqual(job?.artifacts.map((item) => [item.name, item.hasReport]), [["karate-reports.zip", true]]);
  assert.deepEqual(job?.result?.tests.map((item) => [item.name, item.durationMs]), [["[1:8] creates", 697], ["[2.1:20] lists", 300], ["[2.2:21] lists", 400]]);
  const [failed] = job?.result?.tests ?? [];
  assert.deepEqual(failed?.tags, ["@smoke"]);
  assert.deepEqual(failed?.steps?.map((step) => [step.prefix, step.keyword, step.text, step.status]), [["When", "method", "get", "PASSED"], ["Then", "status", "200", "FAILED"]]);
  // Only the step that failed keeps its log, and cut: the rest is in the report.
  assert.ok(!JSON.stringify(job).includes("request log"));
  assert.ok(JSON.stringify(failed).length < 6_000);
});

test("a report opens with a pass, in a page that cannot act as the visitor", async () => {
  const id = await published({ "results.xml": BOOKING_JUNIT, "karate-reports.zip": REPORT, "notes.zip": { "a.txt": "a" }, "broken.zip": "not a zip" });
  const app = Fastify();
  cleanup.push(() => app.close());
  await app.register(cookie);
  installHostedGuard(app);
  installAuthGuard(app, new AccountService());
  await app.register(reportRoutes);

  const job = await getExecutionJob(INITIAL_WORKSPACE, id);
  const index = (name: string) => job?.artifacts.findIndex((item) => item.name === name) ?? -1;
  const view = (name: string) => `/api/executions/jobs/${id}/artifacts/${index(name)}/view`;
  assert.equal((await app.inject(view("karate-reports.zip"))).statusCode, 401);

  // The same routes, with the visitor already signed in.
  const inside = Fastify();
  cleanup.push(() => inside.close());
  signedIn(inside);
  await inside.register(reportRoutes);
  const start = await inside.inject(view("karate-reports.zip"));
  assert.equal(start.statusCode, 302);
  const address = String(start.headers.location);
  assert.match(address, /\/karate-reports\/index\.html$/);
  for (const name of ["notes.zip", "broken.zip"]) assert.equal((await inside.inject(view(name))).statusCode, 404, name);

  const page = await app.inject(address);
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /localStorage.*<body>start/s);
  const policy = String(page.headers["content-security-policy"]);
  assert.match(policy, /^sandbox allow-scripts/);
  assert.doesNotMatch(policy, /allow-same-origin/);
  // The libraries of the reports are loaded; nothing is sent out.
  assert.match(policy, /style-src [^;]*https:\/\/cdn\.jsdelivr\.net/);
  assert.match(policy, /connect-src 'self' data: blob:;/);

  const at = (path: string) => address.replace("index.html", path);
  assert.match(String((await app.inject(at("res/app.js"))).headers["content-type"]), /javascript/);
  assert.equal((await app.inject(at("nothing.js"))).statusCode, 404);
  assert.equal((await app.inject(at("..%2f..%2f..%2fetc%2fhosts"))).statusCode, 404);

  // A pass opens its own file only, and does not last for ever.
  const pass = createReportPass(id, index("karate-reports.zip"));
  assert.equal((await app.inject(`/api/reports/${id}/${index("notes.zip")}${pass.slice(1)}/a.txt`)).statusCode, 404);
  assert.equal((await app.inject(`/api/reports/other/${pass}/karate-reports/index.html`)).statusCode, 404);
  const old = createReportPass(id, index("karate-reports.zip"), Date.now() - REPORT_ACCESS_MS - 1_000);
  const expired = await app.inject(`/api/reports/${id}/${old}/karate-reports/index.html`);
  assert.deepEqual([expired.statusCode, expired.headers.location], [302, view("karate-reports.zip")]);
});
