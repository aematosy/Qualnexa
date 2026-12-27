/** The engine as a program of its own, against the real API of Qualnexa, killed while it works. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import multipart from "@fastify/multipart";
import Fastify from "fastify";

import { executionRoutes } from "../api/execution-routes.js";
import { runnerRoutes } from "../api/runner-routes.js";
import { readLogEntries } from "../core/execution/execution-log-store.js";
import { ExecutionService } from "../core/execution/execution-service.js";
import { getExecutionJob, pendingExecutionWrites } from "../core/execution/execution-store.js";
import type { ExecutionJob, ExecutionPlan } from "../core/execution/model.js";
import { listProjects } from "../core/project/project-store.js";
import { RunnerService } from "../core/runners/runner-service.js";
import { all } from "../infrastructure/persistence/database.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { RunnerClient } from "./client.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

const backend = fileURLToPath(new URL("../../", import.meta.url));

/** Stands for Playwright: says who it is, leaves a report, and lasts only the first time. */
const PLAYWRIGHT = `#!/usr/bin/env node
const { appendFileSync, existsSync, mkdirSync, writeFileSync } = require("node:fs");
const { dirname } = require("node:path");
// Getting the browsers is not running the tests.
if (process.argv[2] !== "test") process.exit(0);
appendFileSync("runs", process.pid + "\\n");
const file = process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE || process.env.PLAYWRIGHT_JUNIT_OUTPUT_NAME;
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, '<testsuites><testsuite name="a" tests="1"><testcase name="pays" classname="a"/></testsuite></testsuites>');
if (!existsSync("quick")) setTimeout(() => {}, 120000);
`;

function isAlive(pid: number): boolean {
  try { return process.kill(pid, 0); } catch { return false; }
}

async function until<T>(find: () => Promise<T | undefined | false> | T | undefined | false, what: string, more?: () => Promise<string>): Promise<T> {
  for (const end = Date.now() + 40_000; Date.now() < end;) {
    const found = await find();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return assert.fail(`timed out waiting for ${what}\n${await more?.() ?? ""}`);
}

test("an engine killed while it runs leaves no process, no phantom and no second run", async () => {
  const database = await useTempDatabase();
  const base = realpathSync(mkdtempSync(join(tmpdir(), "qualnexa-crash-")));
  const saved = process.env.QUALNEXA_DATA_DIR;
  process.env.QUALNEXA_DATA_DIR = join(base, "cloud");
  const directory = join(base, "runner");
  const data = join(directory, "data");
  const project = join(base, "shop");
  const bin = join(project, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(directory);
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "shop", devDependencies: { "@playwright/test": "1.50.0" } }));
  writeFileSync(join(project, "playwright.config.ts"), "export default {};\n");
  writeFileSync(join(project, "pay.spec.ts"), "import { test } from '@playwright/test';\ntest('pays', async () => {});\n");
  writeFileSync(join(bin, "playwright"), PLAYWRIGHT);
  chmodSync(join(bin, "playwright"), 0o755);
  // Not "%~dp0": called by npx, it is the folder of the project.
  writeFileSync(join(bin, "playwright.cmd"), '@node "node_modules\\.bin\\playwright" %*\r\n');

  const app = Fastify();
  const runners = new RunnerService();
  await app.register(multipart);
  app.addHook("onRequest", async (request) => {
    request.account = { workspace: INITIAL_WORKSPACE, id: "a", email: "admin@team.test", name: "Admin", role: "ADMIN" } as NonNullable<typeof request.account>;
  });
  await executionRoutes(app, new ExecutionService([], [], { execute: () => assert.fail("the server runs nothing") }), runners);
  await runnerRoutes(app, runners);
  const server = await app.listen({ port: 0, host: "127.0.0.1" });
  const { code } = runners.createCode(INITIAL_WORKSPACE, "admin@team.test");
  const { token } = await new RunnerClient(server).connect({ code, name: "Laptop", platform: process.platform });
  writeFileSync(join(directory, "config.json"), JSON.stringify({ server, token, folders: [{ id: "shop", name: "shop", path: project }], roots: [] }));

  const { QUALNEXA_DATA_DIR: _data, DATABASE_URL: _url, ...env } = process.env;
  let output = "";
  let engine: ChildProcess | undefined;
  const begin = () => {
    engine = spawn(process.execPath, ["--import", "tsx", "src/runner/engine.ts", "start"], { cwd: backend, stdio: ["ignore", "pipe", "pipe"], env: { ...env, QUALNEXA_RUNNER_DIR: directory, QUALNEXA_TOOLS_DIR: "" } });
    for (const stream of [engine.stdout, engine.stderr]) stream?.on("data", (chunk) => { output += String(chunk); });
    return engine;
  };
  const processes = () => existsSync(join(project, "runs")) ? readFileSync(join(project, "runs"), "utf8").trim().split("\n").map(Number) : [];
  const work = () => existsSync(join(data, "work")) ? readdirSync(join(data, "work")) : [];
  const run = async () => {
    const [shared] = await listProjects(INITIAL_WORKSPACE);
    const plan = await app.inject({ method: "POST", url: "/api/executions/plan", payload: { projectId: shared?.id, selection: { type: "ALL" } } });
    const job = await app.inject({ method: "POST", url: "/api/executions/jobs", payload: { planId: plan.json<ExecutionPlan>().id } });
    assert.equal(job.statusCode, 202, job.body);
    return job.json<ExecutionJob>().id;
  };
  const ended = (id: string) => until(async () => {
    const job = await getExecutionJob(INITIAL_WORKSPACE, id);
    return job && !["QUEUED", "RUNNING"].includes(job.status) && job;
  }, `${id} to end\n${output}`);

  try {
    const first = begin();
    await until(async () => (await listProjects(INITIAL_WORKSPACE)).length > 0, "the project");
    const interrupted = await run();
    const pid = await until(() => processes()[0], "the tests", async () => [JSON.stringify(await getExecutionJob(INITIAL_WORKSPACE, interrupted)), ...(await readLogEntries(interrupted, 0, 200)).entries.map(({ text }) => text), output].join("\n"));
    await until(async () => (await getExecutionJob(INITIAL_WORKSPACE, interrupted))?.status === "RUNNING", "RUNNING");
    assert.ok(isAlive(pid));

    const dead = once(first, "exit");
    first.kill("SIGKILL");
    await dead;
    await until(() => !isAlive(pid), "the tests to stop with the engine");
    assert.equal((await getExecutionJob(INITIAL_WORKSPACE, interrupted))?.status, "RUNNING", "nobody said that it ended");
    assert.ok(!existsSync(join(data, "postgres")), "no state in the disk");

    // It comes back: Qualnexa closes the run and nobody repeats it.
    begin();
    const job = await ended(interrupted);
    assert.equal(job.status, "ERROR");
    assert.match(job.error ?? "", /stopped while this execution was running/);
    assert.ok(!job.result);
    assert.equal(processes().length, 1);
    assert.deepEqual(work(), [interrupted]);
    assert.ok(readdirSync(join(data, "work", interrupted)).includes("reports"), "what it left stays to find out what happened");

    // The next one is normal, and leaves nothing.
    writeFileSync(join(project, "quick"), "");
    const next = await run();
    const { status, result } = await ended(next);
    assert.equal(status, "PASSED", output);
    assert.equal(result?.total, 1);
    await until(() => work().length === 1, "its folder to be deleted");
    assert.deepEqual(readdirSync(data).sort(), ["attempts", "postgres.lock", "work"], "everything of a run is in its folder");
    assert.equal(processes().length, 2);
    assert.equal((await all("SELECT id FROM executions")).length, 2, "one execution for each request");

    const last = engine as unknown as ChildProcess;
    const exit = once(last, "exit");
    writeFileSync(join(directory, "stop"), "");
    assert.equal((await exit)[0], 0, output);
    assert.deepEqual(readdirSync(data).filter((name) => name.startsWith("postgres")), []);
  } finally {
    engine?.kill("SIGKILL");
    for (const pid of processes()) if (isAlive(pid)) process.kill(pid);
    await app.close();
    await pendingExecutionWrites();
    await database.dispose();
    if (saved === undefined) delete process.env.QUALNEXA_DATA_DIR;
    else process.env.QUALNEXA_DATA_DIR = saved;
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
});
