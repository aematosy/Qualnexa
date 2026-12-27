import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";

import { testSourceRoutes } from "../api/test-source-routes.js";
import { executionRoutes } from "../api/execution-routes.js";
import { runnerRoutes } from "../api/runner-routes.js";
import { createInspectionService } from "../composition.js";
import type { Role } from "../core/accounts/account-store.js";
import type { ProcessExecutor } from "../core/execution/contracts.js";
import { onExecutionFinished } from "../core/execution/execution-events.js";
import { readLogEntries, resetLogMemory } from "../core/execution/execution-log-store.js";
import { ExecutionService } from "../core/execution/execution-service.js";
import { getExecutionJob, pendingExecutionWrites, recoverInterruptedExecutions, resetExecutionMemory } from "../core/execution/execution-store.js";
import type { ExecutionJob, ExecutionPlan, ExecutionSelection, ProcessSpecification } from "../core/execution/model.js";
import { listProjects } from "../core/project/project-store.js";
import type { ProjectManifest } from "../core/project/model.js";
import { LOST_MS, CODE_TTL_MS, RunnerService } from "../core/runners/runner-service.js";
import { NodeBuildCommandAdapter } from "../adapters/execution/node/node-build-command-adapter.js";
import { NodeExecutionRecipeProvider } from "../adapters/execution/node/node-execution-recipe-provider.js";
import { all } from "../infrastructure/persistence/database.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { RefusedError, RunnerClient } from "./client.js";
import { readConfig, serverAddress, withFolder, writeConfig } from "./config.js";
import { beginWork } from "./work.js";
import { RunnerWorker, type WorkerOptions } from "./worker.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

/** Runs the process as the test says; ends as cancelled when it is killed. */
class FakeExecutor implements ProcessExecutor {
  readonly specifications: ProcessSpecification[] = [];
  killed = 0;
  exitCode: number | undefined = 0;

  execute: ProcessExecutor["execute"] = (specification, onOutput, onSpawn) => new Promise((resolve) => {
    this.specifications.push(specification);
    const startedAt = new Date().toISOString();
    const end = (exitCode: number) => resolve({ exitCode, timedOut: false, startedAt, finishedAt: new Date().toISOString() } as Awaited<ReturnType<ProcessExecutor["execute"]>>);
    onSpawn?.({ kill: () => { this.killed += 1; end(-1); } });
    for (let line = 1; line <= 50; line += 1) onOutput?.({ stream: "stdout", text: `line ${line}\n` });
    if (this.exitCode !== undefined) end(this.exitCode);
  });
}

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let base: string;
let app: FastifyInstance;
let runners: RunnerService;
let server: string;
let role: Role;
let now: number;
let cleanup: (() => unknown)[];
const saved = { data: process.env.QUALNEXA_DATA_DIR, runner: process.env.QUALNEXA_RUNNER_DIR };

beforeEach(async () => {
  database = await useTempDatabase();
  base = mkdtempSync(join(tmpdir(), "qualnexa-runner-"));
  process.env.QUALNEXA_DATA_DIR = join(base, "data");
  process.env.QUALNEXA_RUNNER_DIR = join(base, "runner");
  role = "ADMIN";
  now = Date.now();
  cleanup = [];
  await startServer();
});

afterEach(async () => {
  for (const step of cleanup.reverse()) await step();
  await app.close();
  await pendingExecutionWrites();
  resetExecutionMemory();
  resetLogMemory();
  await database.dispose();
  rmSync(base, { recursive: true, force: true });
  for (const [name, value] of [["QUALNEXA_DATA_DIR", saved.data], ["QUALNEXA_RUNNER_DIR", saved.runner]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

async function startServer(): Promise<void> {
  app = Fastify();
  runners = new RunnerService(() => now);
  await app.register(multipart);
  app.addHook("onRequest", async (request) => {
    request.account = { workspace: INITIAL_WORKSPACE, id: role, email: `${role.toLowerCase()}@team.test`, name: role, role } as NonNullable<typeof request.account>;
  });
  await executionRoutes(app, new ExecutionService([], [], new FakeExecutor()), runners);
  await runnerRoutes(app, runners);
  await testSourceRoutes(app, createInspectionService(), runners);
  server = await app.listen({ port: 0, host: "127.0.0.1" });
  assert.ok((app.server.address() as AddressInfo).port);
}

/** A Playwright project with two tests in the folder `name`. */
function folder(name: string): string {
  const path = join(base, name);
  mkdirSync(join(path, "tests"), { recursive: true });
  writeFileSync(join(path, "package.json"), JSON.stringify({ name, devDependencies: { "@playwright/test": "1.50.0" } }));
  writeFileSync(join(path, "playwright.config.ts"), "export default { testDir: './tests' };\n");
  writeFileSync(join(path, "tests", "pay.spec.ts"), "import { test } from '@playwright/test';\ntest('pays @smoke', async () => {});\ntest('refunds', async () => {});\n");
  return path;
}

async function connected(name = "Laptop"): Promise<RunnerClient> {
  const { code } = runners.createCode(INITIAL_WORKSPACE, "admin@team.test");
  const { token } = await new RunnerClient(server).connect({ code, name, platform: "darwin" });
  return new RunnerClient(server, token);
}

/** A computer that shares `shop`, working until the test ends. */
async function working(executor = new FakeExecutor(), pickFolder?: WorkerOptions["pickFolder"]) {
  const client = await connected();
  writeConfig(withFolder(readConfig(), folder("shop"), "shop"));
  const stop = new AbortController();
  const messages: string[] = [];
  const worker = new RunnerWorker({
    client, inspection: createInspectionService(), log: (text) => messages.push(text), signal: stop.signal, reportEveryMs: 10, pickFolder,
    execution: new ExecutionService([new NodeExecutionRecipeProvider()], [new NodeBuildCommandAdapter()], executor),
  });
  const running = worker.run();
  const end = async () => { stop.abort(); await running; };
  cleanup.push(end);
  const project = await until(async () => (await listProjects(INITIAL_WORKSPACE)).find((item) => item.name === "shop"), "the project");
  return { client, executor, project, messages, worker, end };
}

async function until<T>(find: () => Promise<T | undefined | false> | T | undefined | false, what: string): Promise<T> {
  for (let attempt = 0; attempt < 600; attempt += 1) {
    const found = await find();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return assert.fail(`timed out waiting for ${what}`);
}

const post = (url: string, payload: object = {}) => app.inject({ method: "POST", url, payload });

async function prepare(project: ProjectManifest, selection: ExecutionSelection = { type: "ALL" }, environment?: string): Promise<ExecutionPlan> {
  const response = await post("/api/executions/plan", { projectId: project.id, selection, environment });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

async function start(project: ProjectManifest, selection?: ExecutionSelection, environment?: string): Promise<string> {
  const response = await post("/api/executions/jobs", { planId: (await prepare(project, selection, environment)).id });
  assert.equal(response.statusCode, 202, response.body);
  return response.json<ExecutionJob>().id;
}

const status = (id: string, ...wanted: string[]) => until(async () => {
  const job = await getExecutionJob(INITIAL_WORKSPACE, id);
  return job && wanted.includes(job.status) && job;
}, `${id} to be ${wanted.join(" or ")}`);
const ended = (id: string) => status(id, "PASSED", "FAILED", "NO_RESULTS", "ERROR", "CANCELLED", "TIMEOUT");
const logOf = async (id: string) => (await readLogEntries(id, 0, 1_000)).entries.map((entry) => entry.text);

test("a code connects one computer, once and for ten minutes", async () => {
  const { code } = runners.createCode(INITIAL_WORKSPACE, "admin@team.test");
  const connect = (value: string) => new RunnerClient(server).connect({ code: value, name: "Laptop", platform: "linux" });
  await assert.rejects(connect("AAAA-AAAA"), RefusedError);
  assert.match((await connect(` ${code.toLowerCase()} `)).token, /^qnr_/);
  await assert.rejects(connect(code), /not valid or has expired/);

  const late = runners.createCode(INITIAL_WORKSPACE, "admin@team.test");
  now += CODE_TTL_MS;
  await assert.rejects(connect(late.code), RefusedError);
  assert.equal((await runners.list(INITIAL_WORKSPACE)).length, 1);
});

test("only administrators connect, change and disconnect computers", async () => {
  await connected();
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  role = "MEMBER";
  assert.equal((await post("/api/runners/codes")).statusCode, 403);
  assert.equal((await app.inject({ method: "PATCH", url: `/api/runners/${runner?.id}`, payload: { membersCanRun: true } })).statusCode, 403);
  assert.equal((await app.inject({ method: "DELETE", url: `/api/runners/${runner?.id}` })).statusCode, 403);
  const list = await app.inject("/api/runners");
  assert.equal(list.statusCode, 200);
  assert.doesNotMatch(list.body, /hash|qnr_/);
});

test("without its token nothing of a computer answers", async () => {
  for (const url of ["projects", "next", "folder", "executions/x/events", "executions/x/result"]) {
    const response = await app.inject({ method: "POST", url: `/api/runner/v1/${url}`, payload: {}, headers: { authorization: `Bearer qnr_${"0".repeat(12)}_${"0".repeat(64)}` } });
    assert.equal(response.statusCode, 401, url);
  }
});

test("a computer shares its tests and no path of it", async () => {
  const { project } = await working();
  assert.equal(project.source.type, "RUNNER");
  assert.equal(project.testCatalog.testCount, 2);
  assert.ok(!JSON.stringify(project).includes(base), "no path of the computer");
});

test("a run chosen in the page happens in the computer and its result comes back", async () => {
  const { executor, project } = await working();
  const finished: string[] = [];
  cleanup.push(onExecutionFinished((job) => { finished.push(job.id); }));
  const test = project.testCatalog.containers[0]?.tests[0];

  const id = await start(project, { type: "TESTS", testIds: [test?.id ?? ""] });
  const job = await ended(id);

  assert.equal(job.status, "NO_RESULTS", job.error);
  assert.equal(job.runner?.name, "Laptop");
  assert.equal(job.exitCode, 0);
  assert.equal(job.trigger, "MANUAL");
  assert.equal(executor.specifications.length, 1);
  assert.equal(executor.specifications[0]?.workingDirectory, join(base, "shop"));
  assert.ok(finished.includes(id), "notifications and analysis learn of it");

  const lines = (await logOf(id)).filter((line) => /^line \d+$/.test(line));
  assert.deepEqual(lines, Array.from({ length: 50 }, (_, index) => `line ${index + 1}`), "every line, once and in order");
});

/** What the computer keeps of its runs. */
const workOf = () => readdirSync(join(base, "data", "work"));

test("the files of a run leave the computer only when Qualnexa confirms them", async () => {
  const { client, project, messages } = await working();
  const send = client.result.bind(client);
  const during: string[][] = [];

  client.result = async (...values) => {
    during.push(workOf());
    // The first time it does not arrive.
    if (during.length === 1) throw new Error("socket closed");
    return send(...values);
  };
  const confirmed = await start(project);
  assert.equal((await ended(confirmed)).status, "NO_RESULTS");
  await until(() => workOf().length === 0, "its folder to be deleted");
  assert.deepEqual(during, [[confirmed], [confirmed]]);
  await until(async () => (await all("SELECT id FROM executions")).length === 1, "the database of the engine to be empty");

  client.result = async () => false;
  const refused = await start(project);
  await until(() => messages.some((text) => text.includes("does not have all the files")), "the message");
  assert.deepEqual(workOf(), [refused]);
  assert.deepEqual(readdirSync(join(base, "data", "work", refused)).sort(), ["reports", "run.json"]);
});

test("when the network fails after sending and before the answer, Qualnexa has it once and nothing is lost", async () => {
  const { client, executor, project, messages } = await working();
  const send = client.result.bind(client);
  const answers: boolean[] = [];
  client.result = async (...values) => {
    answers.push(await send(...values));
    if (answers.length === 1) throw new Error("socket closed");
    return answers.at(-1) ?? false;
  };
  const id = await start(project);
  const { status: outcome, finishedAt } = await ended(id);
  await until(() => messages.some((text) => text.includes("does not have all the files")), "the message");

  assert.deepEqual(answers, [true, false], "the second one changes nothing");
  const job = await getExecutionJob(INITIAL_WORKSPACE, id);
  assert.deepEqual([job?.status, job?.finishedAt], [outcome, finishedAt]);
  assert.deepEqual(workOf(), [id], "without the answer its files are not deleted");
  assert.equal(executor.specifications.length, 1);
});

test("the network can fail after accepting a run: it runs once and tells it later", async () => {
  const { client, executor, project } = await working();
  const send = client.events.bind(client);
  let failures = 0;
  client.events = async (...values) => {
    if (failures === 0) {
      failures += 1;
      throw new Error("socket closed");
    }
    return send(...values);
  };
  const id = await start(project);
  await until(() => executor.specifications.length > 0, "the process");
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, id))?.status, "QUEUED", "Qualnexa only says what it knows");
  assert.equal((await ended(id)).status, "NO_RESULTS");
  assert.equal((await logOf(id)).filter((line) => /^line \d+$/.test(line)).length, 50);
  assert.equal(executor.specifications.length, 1);
});

test("the same execution sent again is not run twice", async () => {
  const { executor, project, worker } = await working();
  const execute = worker.execute.bind(worker);
  let times = 2;
  worker.execute = async (task) => { for (let turn = 0; turn < times; turn += 1) await execute(task); };

  // After it ended: Qualnexa keeps the result that it had.
  const id = await start(project);
  assert.equal((await ended(id)).status, "NO_RESULTS");
  const next = await start(project);
  await ended(next);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, id))?.status, "NO_RESULTS");
  assert.equal(executor.specifications.length, 2, "one for each execution");

  // The engine died before saying that it had begun.
  times = 1;
  worker.execute = (task) => {
    beginWork(task.executionId, "shop");
    return execute(task);
  };
  const job = await ended(await start(project));
  assert.equal(job.status, "ERROR");
  assert.match(job.error ?? "", /not repeated/);
  assert.equal(executor.specifications.length, 2);
});

test("the computer refuses what is not in its own code", async () => {
  const { client, executor, project } = await working();
  assert.ok(client);
  const id = await start(project, { type: "ALL" }, "--config=/tmp/evil.js");
  assert.match((await ended(id)).error ?? "", /environment is not valid/);

  const [label] = project.testCatalog.labels;
  if (label) {
    const labels = await start(project, { type: "LABELS", labels: [label, "x --hook=evil"], labelMatch: "ANY" });
    assert.match((await ended(labels)).error ?? "", /no longer exists/);
  }

  rmSync(join(base, "shop", "tests", "pay.spec.ts"));
  assert.equal((await ended(await start(project))).status, "ERROR", "the code changed after it was shared");
  assert.equal(executor.specifications.length, 0);
});

test("cancelling stops the process of the computer", async () => {
  const executor = new FakeExecutor();
  executor.exitCode = undefined;
  const { project } = await working(executor);
  const id = await start(project);
  await status(id, "RUNNING");
  // It says so a moment before: cancelled then, no process would start.
  await until(() => executor.specifications.length > 0, "the process");
  assert.equal((await post(`/api/executions/jobs/${id}/cancel`)).statusCode, 202);
  assert.equal((await ended(id)).status, "CANCELLED");
  assert.equal(executor.killed > 0, true);
});

test("with the computer off a run waits, can be cancelled, and starts when it is back", async () => {
  const { project, end } = await working();
  // Turned off while it waits for work, not on its way to ask for it.
  await until(() => runners["waiting"].size > 0, "it to wait for work");
  await end();
  await until(async () => !(await runners.list(INITIAL_WORKSPACE))[0]?.online, "it to be off");

  assert.ok((await prepare(project)).readiness.some((check) => check.id === "computer" && check.status === "WARNING"));
  const [first, second] = [await start(project), await start(project)];
  assert.equal((await post(`/api/executions/jobs/${first}/cancel`)).statusCode, 202);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, first))?.status, "CANCELLED");
  now += LOST_MS * 10;
  await runners.finishLost();
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, second))?.status, "QUEUED");
});

test("a restart of Qualnexa loses neither what waits nor what runs", async () => {
  const client = await connected();
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  assert.ok(runner);
  await client.share([{ ...describe(), id: "one" }]);
  const [project] = await listProjects(INITIAL_WORKSPACE);
  assert.ok(project);
  const [running, waiting] = [await start(project), await start(project)];
  assert.equal((await client.next()).task?.executionId, running);
  await client.events(running, { started: { at: new Date(now).toISOString(), command: "npx playwright test" }, from: 1, entries: [{ stream: "stdout", text: "before" }] });
  await pendingExecutionWrites();

  await app.close();
  resetExecutionMemory();
  resetLogMemory();
  assert.equal(await recoverInterruptedExecutions(), 0);
  await startServer();
  const again = new RunnerClient(server, (client as unknown as { token: string }).token);

  assert.deepEqual(await again.events(running, { from: 2, entries: [{ stream: "stdout", text: "after" }] }), { stop: false });
  await again.result(running, { status: "PASSED", exitCode: 0, durationMs: 5 }, []);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, running))?.status, "PASSED");
  // It forgot what the computer offered, and asks first.
  assert.deepEqual((await again.next()).change, { type: "SEND_AGAIN" });
  await again.share([{ ...describe(), id: "one" }]);
  assert.equal((await again.next()).task?.executionId, waiting);
});

test("a repeated report adds no line and a repeated result changes nothing", async () => {
  const client = await connected();
  await client.share([describe()]);
  const [project] = await listProjects(INITIAL_WORKSPACE);
  assert.ok(project);
  const id = await start(project);
  await client.next();
  const events = { started: { at: new Date(now).toISOString(), command: "x" }, from: 1, entries: [{ stream: "stdout" as const, text: "one" }] };
  await client.events(id, events);
  await client.events(id, events);
  await client.events(id, { from: 1, entries: [...events.entries, { stream: "stdout", text: "two" }] });
  assert.deepEqual((await logOf(id)).slice(1), ["one", "two"]);

  const file = join(base, "log.txt");
  writeFileSync(file, "evidence");
  await client.result(id, { status: "FAILED", exitCode: 1 }, [{ name: "../../log.txt", path: file }]);
  await client.result(id, { status: "PASSED", exitCode: 0 }, []);
  const job = await getExecutionJob(INITIAL_WORKSPACE, id);
  assert.equal(job?.status, "FAILED");
  assert.deepEqual(job?.artifacts.map((artifact) => [artifact.relativePath.includes("/"), artifact.sizeBytes]), [[false, 8]]);
});

test("a computer that stops half way does not leave a run in progress", async () => {
  const client = await connected();
  await client.share([describe()]);
  const [project] = await listProjects(INITIAL_WORKSPACE);
  assert.ok(project);
  const started = { started: { at: new Date(now).toISOString(), command: "x" }, from: 1, entries: [] };

  // It came back without having finished: asking for work says so.
  const first = await start(project);
  const second = await start(project);
  await client.next();
  await client.events(first, started);
  assert.equal((await client.next()).task?.executionId, second);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, first))?.status, "ERROR");

  // It never came back.
  await client.events(second, started);
  now += LOST_MS - 1;
  await runners.finishLost();
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, second))?.status, "RUNNING");
  now += 1;
  await runners.finishLost();
  assert.match((await getExecutionJob(INITIAL_WORKSPACE, second))?.error ?? "", /No news from Laptop/);
  assert.deepEqual(await client.events(second, { from: 1, entries: [] }), { stop: true });
});

test("members run on a computer only when an administrator allows it", async () => {
  const client = await connected();
  await client.share([describe()]);
  const [project] = await listProjects(INITIAL_WORKSPACE);
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  assert.ok(project && runner);
  const plan = await prepare(project);

  role = "MEMBER";
  assert.equal((await post("/api/executions/plan", { projectId: project.id, selection: { type: "ALL" } })).statusCode, 403);
  assert.equal((await post("/api/executions/jobs", { planId: plan.id })).statusCode, 403);
  await runners.allowMembers(INITIAL_WORKSPACE, runner.id, true);
  assert.equal((await post("/api/executions/jobs", { planId: plan.id })).statusCode, 202);
});

test("one computer cannot touch the runs of another", async () => {
  const [mine, other] = [await connected("Mine"), await connected("Other")];
  await mine.share([describe()]);
  const [project] = await listProjects(INITIAL_WORKSPACE);
  assert.ok(project);
  const id = await start(project);
  assert.deepEqual(await other.events(id, { started: { at: new Date(now).toISOString(), command: "x" }, from: 1, entries: [] }), { stop: true });
  await other.result(id, { status: "PASSED" }, []);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, id))?.status, "QUEUED");
});

test("a disconnected computer is refused, and connecting it again keeps its projects", async () => {
  const client = await connected();
  await client.share([describe()]);
  const [project] = await listProjects(INITIAL_WORKSPACE);
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  assert.ok(project && runner);
  const id = await start(project);

  assert.equal((await app.inject({ method: "DELETE", url: `/api/runners/${runner.id}` })).statusCode, 200);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, id))?.status, "CANCELLED");
  await assert.rejects(client.next(), (error) => error instanceof RefusedError && error.status === 401);
  assert.equal((await listProjects(INITIAL_WORKSPACE))[0]?.available, false);
  assert.equal((await post("/api/executions/plan", { projectId: project.id, selection: { type: "ALL" } })).json<ExecutionPlan>().status, "BLOCKED");

  const { code } = runners.createCode(INITIAL_WORKSPACE, "admin@team.test");
  const { token } = await new RunnerClient(server).connect({ code, name: "Laptop", platform: "darwin", earlierToken: (client as unknown as { token: string }).token });
  await new RunnerClient(server, token).share([describe()]);
  const projects = await listProjects(INITIAL_WORKSPACE);
  assert.deepEqual([projects.length, projects[0]?.id, projects[0]?.available], [1, project.id, undefined]);
});

test("the settings of the computer are private and accept only a safe address", { skip: process.platform === "win32" }, () => {
  writeConfig(withFolder(withFolder({ folders: [], roots: [], token: "t" }, "/a", "a"), "/a", "a"));
  assert.equal(readConfig().folders.length, 1);
  assert.equal(statSync(join(base, "runner", "config.json")).mode & 0o777, 0o600);
  assert.equal(serverAddress("https://qualnexa.example.com/#/settings"), "https://qualnexa.example.com");
  for (const bad of ["http://qualnexa.example.com", "ftp://x", "qualnexa"]) assert.throws(() => serverAddress(bad));
});

function describe() {
  const vocabulary = { container: "File", test: "Test", label: "Tag" };
  return {
    id: "one", name: "shop", runtimes: [{ type: "NODE" as const }], buildTools: [{ type: "NPM", wrapperAvailable: false }],
    frameworks: [{ id: "playwright", displayName: "Playwright", capabilities: [], vocabulary, selectors: [] }],
    testCatalog: { containers: [{ id: "pay", frameworkId: "playwright", name: "pay", path: "pay.spec.ts", vocabulary, labels: [], tests: [{ id: "pay:1", name: "pays", path: "pay.spec.ts", labels: [] }] }], labels: [], selectors: [], testCount: 1 },
    environments: [], executionProfiles: [], inspectionStatus: "INSPECTED" as const,
  };
}

test("an authorized folder offers its projects, and one is added and removed from Qualnexa", async () => {
  const { messages, worker } = await working();
  const kept = join(base, "all");
  mkdirSync(kept);
  for (const name of ["orders", "node_modules/ignored", "team/claims"]) {
    mkdirSync(join(kept, name, ".."), { recursive: true });
    folder(`all/${name}`);
  }
  mkdirSync(join(kept, "notes"));
  writeConfig({ ...readConfig(), roots: [kept] });
  await worker.share();

  type View = { id: string; projects: { id: string; name: string }[]; found: { id: string; name: string; path: string }[] };
  const view = async () => ((await app.inject({ method: "GET", url: "/api/runners" })).json() as View[])[0] as View;
  const offered = await until(async () => { const item = await view(); return item.found.length === 2 && item; }, "what it offers");
  assert.deepEqual(offered.found.map((item) => item.path).sort(), ["all/orders", "all/team/claims"]);

  const orders = offered.found.find((item) => item.name === "orders");
  const url = `/api/runners/${offered.id}/projects`;
  // Only what the computer offered, never a path, and only an administrator.
  assert.equal((await post(url, { foundId: kept })).statusCode, 409);
  role = "MEMBER";
  assert.equal((await post(url, { foundId: orders?.id })).statusCode, 403);
  role = "ADMIN";
  assert.equal((await post(url, { foundId: orders?.id })).statusCode, 202);

  const added = await until(async () => { const item = await view(); return item.found.length === 1 && item.projects.find((project) => project.name === "orders"); }, "the added project");
  assert.ok(readConfig().folders.some((item) => item.path === join(kept, "orders")));
  assert.ok(messages.some((text) => text.includes("all/team/claims")));

  assert.equal((await app.inject({ method: "DELETE", url: `${url}/${added.id}` })).statusCode, 202);
  await until(async () => (await view()).found.length === 2, "the project offered again");
  assert.equal(readConfig().folders.length, 1);
});

test("after a restart the server asks for the offer again, and an older runner is not asked anything", async () => {
  const { token } = await new RunnerClient(server).connect({ code: runners.createCode(INITIAL_WORKSPACE, "admin@team.test").code, name: "Laptop", platform: "darwin" });
  await new RunnerClient(server, token).share([], [{ id: "a", name: "orders", path: "all/orders", frameworks: ["Playwright"] }]);
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  assert.equal(runner?.found.length, 1);

  const again = new RunnerService(() => now);
  const row = await again.authenticate(token);
  assert.ok(row);
  assert.deepEqual(await again.next(row, 0), { change: { type: "SEND_AGAIN" } });
  assert.deepEqual(await again.next(row, 0, undefined, 1), { task: undefined });
});

test("a folder is chosen in a window of the computer, and its project is added", async () => {
  const paths: (string | undefined | Error)[] = [];
  const startedIn: (string | undefined)[] = [];
  await working(new FakeExecutor(), async (_signal, startIn) => {
    startedIn.push(startIn);
    const path = paths.shift();
    if (path instanceof Error) throw path;
    return path;
  });
  const [runner] = await until(async () => { const list = await runners.list(INITIAL_WORKSPACE); return list[0]?.choosesFolders && list; }, "it to say what it understands");
  const url = `/api/runners/${runner?.id}/folder`;
  const choose = async (path: string | undefined | Error) => {
    paths.push(path);
    const asked = await post(url);
    assert.equal(asked.statusCode, 202, asked.body);
    return until(async () => {
      const [item] = await runners.list(INITIAL_WORKSPACE);
      const choice = item?.choosing;
      return choice?.id === asked.json<{ id: string }>().id && choice.status !== "OPEN" && (choice.status !== "ADDED" || choice.projectId !== undefined) && { ...choice, found: item?.found };
    }, "the answer");
  };

  role = "MEMBER";
  assert.equal((await post(url)).statusCode, 403);
  role = "ADMIN";

  const added = await choose(folder("orders"));
  assert.equal((await listProjects(INITIAL_WORKSPACE)).find((item) => item.id === added.projectId)?.name, "orders");
  assert.equal(startedIn[0], base, "it opens where the last project was");
  assert.equal((await choose(join(base, "orders"))).projectId, added.projectId, "a folder already shared opens its project");

  assert.equal((await choose(undefined)).status, "CANCELLED");
  mkdirSync(join(base, "notes"));
  const without = await choose(join(base, "notes"));
  assert.equal(without.status, "FAILED");
  assert.match(without.message ?? "", /No tests were found in notes/);
  assert.match((await choose(Object.assign(new Error("EPERM"), { code: "EPERM" }))).message ?? "", /outside Desktop/);

  mkdirSync(join(base, "all"));
  folder("all/claims");
  assert.equal((await choose(join(base, "all"))).status, "SEVERAL");
  await until(async () => (await runners.list(INITIAL_WORKSPACE))[0]?.found.some((item) => item.path === "all/claims"), "the projects to choose from");
});

test("a window is not asked of a computer that cannot open it", async () => {
  await connected();
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  const response = await post(`/api/runners/${runner?.id}/folder`);
  assert.equal(response.statusCode, 409);
  assert.equal((await post("/api/runners/unknown/folder")).statusCode, 404);
});

test("a computer says what it has installed and shows a test when asked, with no path of it", async () => {
  const { project } = await working();
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  // The computer shares its projects a moment before it asks for work.
  let tools = await app.inject(`/api/runners/${runner?.id}/tools`);
  await until(async () => (tools.statusCode === 200 ? tools : tools = await app.inject(`/api/runners/${runner?.id}/tools`)).statusCode === 200, "what it has installed");
  assert.ok(tools.json<{ runtimes: { type: string }[] }>().runtimes.some((item) => item.type === "NODE"));
  assert.ok(!tools.body.includes(process.execPath), "no path");

  const testId = project.testCatalog.containers[0]?.tests[0]?.id ?? "";
  const url = `/api/projects/${encodeURIComponent(project.id)}/tests/source?testId=${encodeURIComponent(testId)}`;
  const source = await app.inject(url);
  assert.equal(source.statusCode, 200, source.body);
  assert.match(source.body, /pays @smoke/);
  assert.ok(!source.body.includes(base), "no path");

  role = "MEMBER";
  assert.equal((await app.inject(url)).statusCode, 403);
});

test("a version chosen for a run reaches the computer, and only digits are accepted", async () => {
  const { project } = await working();
  const plan = await post("/api/executions/plan", { projectId: project.id, selection: { type: "ALL" }, toolVersions: { NODE: process.versions.node.split(".")[0] } });
  assert.equal(plan.statusCode, 200, plan.body);
  assert.match(plan.body, /only for this run/);
  const id = (await post("/api/executions/jobs", { planId: plan.json<ExecutionPlan>().id })).json<ExecutionJob>().id;
  assert.equal((await ended(id)).toolVersions?.NODE, process.versions.node.split(".")[0]);
  assert.equal((await post("/api/executions/plan", { projectId: project.id, selection: { type: "ALL" }, toolVersions: { JAVA: "17;rm" } })).statusCode, 400);
});

test("a test can be read while its computer is running another", async () => {
  const executor = new FakeExecutor();
  executor.exitCode = undefined;
  const { project } = await working(executor);
  const id = await start(project);
  await until(() => executor.specifications.length > 0, "the process");
  const testId = project.testCatalog.containers[0]?.tests[0]?.id ?? "";
  const source = await app.inject(`/api/projects/${encodeURIComponent(project.id)}/tests/source?testId=${encodeURIComponent(testId)}`);
  assert.equal(source.statusCode, 200, source.body);
  assert.equal((await post(`/api/executions/jobs/${id}/cancel`)).statusCode, 202);
  await ended(id);
});
