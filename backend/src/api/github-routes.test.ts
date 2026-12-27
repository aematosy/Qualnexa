import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import Fastify, { type FastifyInstance } from "fastify";

import type { Role } from "../core/accounts/account-store.js";
import { readLogEntries, resetLogMemory } from "../core/execution/execution-log-store.js";
import { ExecutionService } from "../core/execution/execution-service.js";
import { getExecutionJob, listExecutions, pendingExecutionWrites, recoverInterruptedExecutions, resetExecutionMemory } from "../core/execution/execution-store.js";
import type { ExecutionJob, ExecutionPlan } from "../core/execution/model.js";
import { GitHubRunService } from "../core/github/github-run-service.js";
import { IngestionService } from "../core/ingestion/ingestion-service.js";
import { registerCiProject } from "../core/project/ci-project.js";
import { getProject } from "../core/project/project-store.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { executionRoutes } from "./execution-routes.js";
import { gitHubRoutes } from "./github-routes.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

const REPOSITORY = "team/api-tests";
const SOURCE = "on:\n  workflow_dispatch:\n    inputs:\n      tags: { type: string }\njobs: { t: { steps: [{ run: ./qualnexa-publish.sh }] } }";
const JUNIT = '<testsuites><testsuite name="s" tests="2" failures="1" time="1"><testcase classname="s" name="a"/><testcase classname="s" name="b"><failure message="no"/></testcase></testsuite></testsuites>';

/** What GitHub answers, and what it was asked. */
let gitHub: { source: string; run: { status: string; conclusion: string | null }; refuse?: { status: number; headers?: Record<string, string> } | undefined; down: boolean; asked: { method: string; path: string; body?: unknown }[] };
let database: Awaited<ReturnType<typeof useTempDatabase>>;
let app: FastifyInstance;
let runs: GitHubRunService;
let role: Role;
let dataDir: string;
const realFetch = globalThis.fetch;
const saved = { data: process.env.QUALNEXA_DATA_DIR, token: process.env.QUALNEXA_GITHUB_TOKEN };

function answer(method: string, path: string): unknown {
  if (path.startsWith("/user/repos")) return [{ full_name: REPOSITORY, default_branch: "main" }, { full_name: "team/old", default_branch: "main", archived: true }];
  if (path.includes("/actions/workflows?")) return { workflows: [{ name: "Tests", path: ".github/workflows/tests.yml", state: "active" }, { name: "Pages", path: "dynamic/pages", state: "active" }] };
  if (path.endsWith("/dispatches")) return { workflow_run_id: 77, run_url: "x", html_url: `https://github.com/${REPOSITORY}/actions/runs/77` };
  if (method === "GET" && path.includes("/actions/runs/77")) return { ...gitHub.run, html_url: "x", run_number: 5, run_started_at: "2026-01-01T00:00:00Z" };
  return {};
}

beforeEach(async () => {
  database = await useTempDatabase();
  dataDir = mkdtempSync(join(tmpdir(), "qualnexa-github-"));
  process.env.QUALNEXA_DATA_DIR = dataDir;
  process.env.QUALNEXA_GITHUB_TOKEN = "key-for-the-test";
  role = "ADMIN";
  gitHub = { source: SOURCE, run: { status: "queued", conclusion: null }, down: false, asked: [] };

  globalThis.fetch = async (url, init) => {
    const { origin, pathname, search } = new URL(String(url));
    assert.equal(origin, "https://api.github.com");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer key-for-the-test");
    const path = pathname + search;
    const method = init?.method ?? "GET";
    gitHub.asked.push({ method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (gitHub.down) throw new TypeError("fetch failed");
    if (gitHub.refuse) return new Response('{"message":"Not for you"}', gitHub.refuse);
    return path.includes("/contents/") ? new Response(gitHub.source) : Response.json(answer(method, path));
  };
  await startServer();
});

afterEach(async () => {
  await app.close();
  globalThis.fetch = realFetch;
  await pendingExecutionWrites();
  resetExecutionMemory();
  resetLogMemory();
  await database.dispose();
  rmSync(dataDir, { recursive: true, force: true });
  for (const [name, value] of [["QUALNEXA_DATA_DIR", saved.data], ["QUALNEXA_GITHUB_TOKEN", saved.token]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

async function startServer(): Promise<void> {
  app = Fastify();
  runs = new GitHubRunService(10, 60);
  app.addHook("onRequest", async (request) => {
    request.account = { workspace: INITIAL_WORKSPACE, id: role, email: "a@team.test", name: role, role } as NonNullable<typeof request.account>;
  });
  await executionRoutes(app, new ExecutionService([], [], { execute: () => assert.fail("nothing runs on the server") }), undefined, runs);
  await gitHubRoutes(app, runs);
}

async function send(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) {
  const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  return { status: response.statusCode, body: response.json() };
}

const link = { repository: REPOSITORY, workflow: "tests.yml", branch: "main" };

async function connected(membersCanRun = false): Promise<string> {
  const { id } = await registerCiProject(INITIAL_WORKSPACE, "API");
  assert.equal((await send("PUT", `/api/projects/${id}/github`, { ...link, membersCanRun })).status, 200);
  return id;
}

async function started(projectId: string, parameters?: Record<string, string>): Promise<{ plan: ExecutionPlan; job: ExecutionJob }> {
  const plan = (await send("POST", "/api/executions/plan", { projectId, selection: { type: "ALL" }, parameters })).body as ExecutionPlan;
  assert.equal(plan.status, "READY");
  const { status, body } = await send("POST", "/api/executions/jobs", { planId: plan.id });
  assert.equal(status, 202);
  return { plan, job: body as ExecutionJob };
}

async function until(id: string, status: string): Promise<ExecutionJob> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const job = await getExecutionJob(INITIAL_WORKSPACE, id);
    if (job?.status === status) return job;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return assert.fail(`${id} never was ${status}: ${JSON.stringify(await getExecutionJob(INITIAL_WORKSPACE, id))}`);
}

async function publish(projectId: string, runId = 77) {
  const ingestion = new IngestionService();
  const { executionId, directory } = await ingestion.allocate();
  writeFileSync(join(directory, "junit.xml"), JUNIT);
  const { executionId: stored } = await ingestion.complete(projectId, executionId, { ciProvider: "github", externalId: `github-${runId}-1-test`, pipelineUrl: `https://github.com/${REPOSITORY}/actions/runs/${runId}`, branch: "main", commit: "abc1234" });
  return { stored, allocated: directory };
}

test("the results of the workflow complete the execution that started it", async () => {
  const projectId = await connected();
  const { plan, job } = await started(projectId, { tags: "@smoke" });

  assert.deepEqual(gitHub.asked.find((item) => item.path.endsWith("/dispatches"))?.body, { ref: "main", inputs: { tags: "@smoke" }, return_run_details: true });
  // A second click is the same execution.
  assert.equal((await send("POST", "/api/executions/jobs", { planId: plan.id })).body.id, job.id);
  assert.equal(gitHub.asked.filter((item) => item.path.endsWith("/dispatches")).length, 1);

  gitHub.run = { status: "in_progress", conclusion: null };
  assert.equal((await until(job.id, "RUNNING")).startedAt, "2026-01-01T00:00:00Z");
  assert.ok((await readLogEntries(job.id, 0, 100)).entries.every((entry) => !entry.text.includes("@smoke")));

  const { stored, allocated } = await publish(projectId);
  assert.equal(stored, job.id);
  assert.equal(existsSync(allocated), false);
  const finished = await until(job.id, "FAILED");
  assert.equal(finished.planId, plan.id);
  assert.equal(finished.trigger, "MANUAL");
  assert.equal(finished.ci?.commit, "abc1234");
  assert.equal(finished.result?.total, 2);

  // Another job of the same run, or another run, are executions of their own.
  assert.notEqual((await publish(projectId, 78)).stored, job.id);
  assert.equal((await listExecutions(INITIAL_WORKSPACE, { projectId }, 10)).items.length, 2);

  // With nothing running, GitHub is left alone.
  await new Promise((resolve) => setTimeout(resolve, 60));
  const asked = gitHub.asked.length;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(gitHub.asked.length, asked);
});

test("a run that ends without results, is cancelled or cannot be followed says so", async () => {
  const projectId = await connected();

  const silent = (await started(projectId)).job;
  gitHub.run = { status: "completed", conclusion: "failure" };
  assert.match((await until(silent.id, "ERROR")).error ?? "", /"failure" and sent no results/);

  gitHub.run = { status: "in_progress", conclusion: null };
  const cancelled = (await started(projectId)).job;
  assert.equal((await send("POST", `/api/executions/jobs/${cancelled.id}/cancel`)).status, 202);
  assert.ok(gitHub.asked.some((item) => item.method === "POST" && item.path.endsWith("/runs/77/cancel")));
  gitHub.run = { status: "completed", conclusion: "cancelled" };
  await until(cancelled.id, "CANCELLED");

  gitHub.run = { status: "in_progress", conclusion: null };
  const lost = (await started(projectId)).job;
  await until(lost.id, "RUNNING");
  gitHub.down = true;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, lost.id))?.status, "RUNNING");
  gitHub.down = false;
  gitHub.refuse = { status: 401 };
  assert.match((await until(lost.id, "ERROR")).error ?? "", /expired or was deleted/);
});

test("a run goes on after a restart of the server", async () => {
  const projectId = await connected();
  gitHub.run = { status: "in_progress", conclusion: null };
  const { job } = await started(projectId);
  await until(job.id, "RUNNING");

  await app.close();
  await pendingExecutionWrites();
  resetExecutionMemory();
  await recoverInterruptedExecutions();
  await startServer();
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, job.id))?.status, "RUNNING");
  assert.equal((await publish(projectId)).stored, job.id);
});

test("what GitHub refuses is told, without ending the session of who asks", async () => {
  const projectId = await connected();
  gitHub.refuse = { status: 401 };
  assert.equal((await send("GET", "/api/github/repositories")).status, 400);
  const plan = (await send("POST", "/api/executions/plan", { projectId, selection: { type: "ALL" } })).body as ExecutionPlan;
  assert.equal(plan.status, "BLOCKED");
  gitHub.refuse = { status: 403, headers: { "x-ratelimit-remaining": "0" } };
  assert.equal((await send("GET", "/api/github/repositories")).status, 503);

  gitHub.refuse = undefined;
  const ready = (await send("POST", "/api/executions/plan", { projectId, selection: { type: "ALL" } })).body as ExecutionPlan;
  gitHub.refuse = { status: 403 };
  const job = (await send("POST", "/api/executions/jobs", { planId: ready.id })).body as ExecutionJob;
  assert.equal(job.status, "ERROR");
  assert.match(job.error ?? "", /Actions \(read and write\)/);

  delete process.env.QUALNEXA_GITHUB_TOKEN;
  assert.equal((await send("GET", "/api/github/repositories")).status, 409);
});

test("only administrators connect a project, and members run it when it is allowed", async () => {
  const projectId = await connected();
  assert.deepEqual((await send("GET", "/api/github/repositories")).body, [{ name: REPOSITORY, defaultBranch: "main" }]);
  assert.deepEqual((await send("GET", `/api/github/workflows?repository=${REPOSITORY}&branch=main`)).body, [{ file: "tests.yml", name: "Tests", runnable: true, publishes: true }]);
  assert.equal((await send("GET", `/api/projects/${projectId}/github/inputs`)).body.length, 1);
  for (const wrong of [{ repository: "../x" }, { repository: "team/.." }, { workflow: "../tests.yml" }, { branch: "a b" }]) {
    assert.equal((await send("PUT", `/api/projects/${projectId}/github`, { ...link, ...wrong })).status, 400);
  }
  gitHub.source = "on: push";
  assert.equal((await send("PUT", `/api/projects/${projectId}/github`, link)).status, 400);
  gitHub.source = SOURCE;

  role = "MEMBER";
  const plan = () => send("POST", "/api/executions/plan", { projectId, selection: { type: "ALL" } });
  assert.equal((await plan()).status, 403);
  assert.equal((await send("PUT", `/api/projects/${projectId}/github`, link)).status, 403);
  assert.equal((await send("GET", "/api/github/repositories")).status, 403);
  role = "ADMIN";
  await connected(true);
  role = "MEMBER";
  assert.equal((await plan()).status, 200);

  // Registering the same name again keeps the connection.
  assert.equal((await registerCiProject(INITIAL_WORKSPACE, "API")).github?.repository, REPOSITORY);
  role = "ADMIN";
  await send("DELETE", `/api/projects/${projectId}/github`);
  assert.equal((await getProject(INITIAL_WORKSPACE, projectId))?.github, undefined);
});
