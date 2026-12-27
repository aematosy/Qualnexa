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
  afterEach,
  beforeEach,
  test,
} from "node:test";

import {
  getExecutionJob,
  resetExecutionMemory,
} from "./execution-store.js";

import {
  readLogEntries,
  resetLogMemory,
} from "./execution-log-store.js";

import {
  onExecutionFinished,
} from "./execution-events.js";

import {
  ExecutionService,
} from "./execution-service.js";

import type {
  ExecutionJobStatus,
  ExecutionPlan,
  ProcessResult,
} from "./model.js";

import type {
  EnvironmentPreparer,
  ProcessExecutor,
} from "./contracts.js";

import type {
  ProjectManifest,
} from "../project/model.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let base: string;
const previousDataDir = process.env.QUALNEXA_DATA_DIR;

beforeEach(async () => {
  database = await useTempDatabase();
  base = mkdtempSync(join(tmpdir(), "qualnexa-run-"));
  process.env.QUALNEXA_DATA_DIR = join(base, "data");
});

afterEach(async () => {
  resetExecutionMemory();
  resetLogMemory();
  await database.dispose();
  rmSync(base, { recursive: true, force: true });
  if (previousDataDir === undefined) delete process.env.QUALNEXA_DATA_DIR;
  else process.env.QUALNEXA_DATA_DIR = previousDataDir;
});

/** An executor whose processes run until the test ends them. */
class ControlledExecutor implements ProcessExecutor {
  readonly processes: { cwd: string; environment: Record<string, string>; killed: string[]; end: (exitCode?: number) => void }[] = [];

  /** Independent executions start in any order: find a process by its folder, not its position. */
  async endLatestIn(folder: string): Promise<void> {
    const inFolder = () => this.processes.filter((process) => process.cwd === join(base, folder)).at(-1);
    await until(() => inFolder() !== undefined, `a process in ${folder}`);
    inFolder()?.end();
  }

  execute: ProcessExecutor["execute"] = (specification, _onOutput, onSpawn) =>
    new Promise<ProcessResult>((resolve) => {
      const startedAt = new Date().toISOString();
      const end = (exitCode = 0) => resolve({ exitCode, timedOut: false, startedAt, finishedAt: new Date().toISOString() } as ProcessResult);
      const killed: string[] = [];
      this.processes.push({ cwd: specification.workingDirectory, environment: specification.environment, killed, end });
      onSpawn?.({ kill: (signal = "SIGTERM") => { killed.push(signal); end(-1); } });
    });
}

function project(id: string, folder = id, frameworks: string[] = []): ProjectManifest {
  const location = join(base, folder);
  mkdirSync(location, { recursive: true });
  return {
    id, name: id, source: { type: "LOCAL_PATH", location }, runtimes: [], buildTools: [],
    frameworks: frameworks.map((name) => ({ id: name, displayName: name, capabilities: [], vocabulary: { container: "File", test: "Test", label: "Tag" }, selectors: [] })),
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 },
    environments: [], executionProfiles: [], inspectionStatus: "INSPECTED",
  };
}

let planNumber = 0;
function plan(projectId: string): ExecutionPlan {
  planNumber += 1;
  return {
    id: `plan-${planNumber}`, projectId, projectName: projectId, selection: { type: "ALL" }, selectedTests: [],
    containerCount: 0, testCount: 0, frameworks: [], runtimes: [], buildTools: [], readiness: [], status: "READY",
  };
}

function setup(limit = 2, preparers: EnvironmentPreparer[] = []) {
  const executor = new ControlledExecutor();
  const service = new ExecutionService([], [], executor, [], () => limit, preparers);
  const start = (target: ProjectManifest, own = plan(target.id)) =>
    service.start(target, own, "MANUAL", { projectId: target.id, customCommand: { executable: "run", arguments: [] } });
  return { executor, service, start };
}

async function until(condition: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const statusOf = async (id: string): Promise<ExecutionJobStatus | undefined> => (await getExecutionJob(INITIAL_WORKSPACE, id))?.status;
const finished = (id: string) => until(async () => !["QUEUED", "RUNNING"].includes(await statusOf(id) ?? "QUEUED"), `${id} to finish`);
const logOf = async (id: string) => (await readLogEntries(id, 0, 100)).entries.map((entry) => entry.text).join("\n");

function write(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

test("the same plan is executed once, however many times it is sent", async () => {
  const { executor, start } = setup();
  const web = project("web");
  const once = plan("web");

  const first = await start(web, once);
  const second = await start(web, once);
  assert.deepEqual([first.created, second.created, second.job.id], [true, false, first.job.id]);

  await until(() => executor.processes.length === 1, "the process");
  executor.processes[0]?.end();
  await finished(first.job.id);

  assert.deepEqual([(await start(web, once)).created, executor.processes.length], [false, 1], "also after it finished");
});

test("the same plan sent twice at once is executed once", async () => {
  const { executor, start } = setup();
  const once = plan("web");
  const both = await Promise.all([start(project("web"), once), start(project("web"), once)]);
  assert.deepEqual([both[0].created, both[1].created, both[0].job.id === both[1].job.id], [true, false, true]);

  await until(() => executor.processes.length === 1, "the process");
  executor.processes[0]?.end();
  await finished(both[0].job.id);
  assert.equal(executor.processes.length, 1);
});

test("no more executions than the limit run at once; the rest wait in QUEUED and start in order", async () => {
  const { executor, start } = setup(2);
  const jobs: string[] = [];
  for (const id of ["a", "b", "c", "d"]) jobs.push((await start(project(id))).job.id);

  await until(() => executor.processes.length === 2, "two processes");
  assert.deepEqual(await Promise.all(jobs.map(statusOf)), ["RUNNING", "RUNNING", "QUEUED", "QUEUED"]);
  assert.match(await logOf(jobs[2] ?? ""), /Waiting for its turn: up to 2/);

  await executor.endLatestIn("b");
  await until(() => executor.processes.length === 3, "the third process");
  assert.deepEqual(await Promise.all(jobs.map(statusOf)), ["RUNNING", "NO_RESULTS", "RUNNING", "QUEUED"]);

  await executor.endLatestIn("a");
  await executor.endLatestIn("c");
  await executor.endLatestIn("d");
  await Promise.all(jobs.map(finished));
});

test("executions that share a folder never overlap, and do not hold back other projects", async () => {
  const { executor, start } = setup(5);
  const root = (await start(project("mono"))).job.id;
  const nested = (await start(project("api", "mono/api"))).job.id;
  const again = (await start(project("mono"))).job.id;
  const other = (await start(project("monolith"))).job.id;

  await until(() => executor.processes.length === 2, "the independent executions");
  assert.deepEqual(await Promise.all([root, nested, again, other].map(statusOf)), ["RUNNING", "QUEUED", "QUEUED", "RUNNING"]);

  await executor.endLatestIn("mono");
  await until(() => executor.processes.length === 3, "the nested project");
  assert.deepEqual(await Promise.all([nested, again].map(statusOf)), ["RUNNING", "QUEUED"]);

  await executor.endLatestIn("mono/api");
  await until(() => executor.processes.length === 4, "the second run of the parent project");
  await executor.endLatestIn("mono");
  await executor.endLatestIn("monolith");
  await Promise.all([root, nested, again, other].map(finished));
});

test("an execution that is waiting can be cancelled, and never starts", async () => {
  const { executor, service, start } = setup(1);
  const events: string[] = [];
  const stopListening = onExecutionFinished((job) => { events.push(`${job.id}:${job.status}`); });
  const running = (await start(project("a"))).job.id;
  const waiting = (await start(project("b"))).job.id;

  assert.equal(await service.requestCancellation(waiting), true);
  assert.equal(await statusOf(waiting), "CANCELLED");
  assert.ok((await getExecutionJob(INITIAL_WORKSPACE, waiting))?.finishedAt);
  assert.match(await logOf(waiting), /Finished: CANCELLED/);

  await until(() => executor.processes.length === 1, "the first process");
  executor.processes[0]?.end();
  await finished(running);
  assert.equal(executor.processes.length, 1);
  assert.deepEqual(events, [`${waiting}:CANCELLED`, `${running}:NO_RESULTS`]);
  assert.equal(await service.requestCancellation(running), false, "already finished");
  stopListening();
});

test("cancelling before the process exists stops the execution", async () => {
  const { executor, service, start } = setup();
  const id = (await start(project("a"))).job.id;

  assert.equal(await service.requestCancellation(id), true);
  await finished(id);
  assert.equal(await statusOf(id), "CANCELLED");
  assert.equal(executor.processes.length, 0);
});

test("files left by earlier executions are not collected as artifacts of this one", async () => {
  const { executor, start } = setup();
  const web = project("web", "web", ["playwright"]);
  const at = (...path: string[]) => join(base, "web", ...path);
  write(at("playwright-report", "index.html"), "old report");
  write(at("test-results", "old", "failure.png"), "old");

  const quiet = (await start(web)).job.id;
  await until(() => executor.processes.length === 1, "the process");
  executor.processes[0]?.end();
  await finished(quiet);
  assert.deepEqual((await getExecutionJob(INITIAL_WORKSPACE, quiet))?.artifacts, []);

  const failing = (await start(web)).job.id;
  await until(() => executor.processes.length === 2, "the second process");
  write(at("test-results", "new", "failure.png"), "new");
  executor.processes[1]?.end();
  await finished(failing);
  assert.deepEqual((await getExecutionJob(INITIAL_WORKSPACE, failing))?.artifacts.map((artifact) => artifact.relativePath), ["test-results/new/failure.png"]);
});

test("Karate steps and native report of an earlier execution are not reused", async () => {
  const { executor, start } = setup();
  const api = project("api", "api", ["karate"]);
  const page = (feature: string, tag: string) =>
    `<script id="karate-data" type="application/json">${JSON.stringify({ name: feature, relativePath: `${feature}.feature`, scenarios: [{ name: "s", tags: [tag], steps: [] }] })}</script>`;
  const pages = join(base, "api", "target", "karate-reports", "feature-html");
  write(join(pages, "a-old.html"), page("Old", "@old"));
  const junit = (name: string) => `<testsuite name="${name}"><testcase classname="${name}" name="s"/></testsuite>`;

  const first = (await start(api)).job.id;
  await until(() => executor.processes.length === 1, "the process");
  write(join(base, "api", "target", "surefire-reports", "TEST-old.xml"), junit("Old"));
  executor.processes[0]?.end();
  await finished(first);
  assert.deepEqual([await statusOf(first), (await getExecutionJob(INITIAL_WORKSPACE, first))?.result?.tests[0]?.tags, (await getExecutionJob(INITIAL_WORKSPACE, first))?.nativeReport], ["PASSED", [], undefined]);

  const second = (await start(api)).job.id;
  await until(() => executor.processes.length === 2, "the second process");
  write(join(pages, "b-new.html"), page("New", "@new"));
  write(join(base, "api", "target", "surefire-reports", "TEST-new.xml"), junit("New"));
  executor.processes[1]?.end();
  await finished(second);
  const job = await getExecutionJob(INITIAL_WORKSPACE, second);
  assert.deepEqual(job?.result?.tests.map((item) => [item.suite, item.tags]), [["New", ["@new"]]]);
  assert.equal(job?.nativeReport?.featurePath, "New.feature");
});

test("a damaged result file is named in the log and the execution is not green", async () => {
  const { executor, start } = setup();
  const id = (await start(project("web"))).job.id;
  await until(() => executor.processes.length === 1, "the process");
  const reports = join(base, "web", "target", "surefire-reports");
  write(join(reports, "TEST-good.xml"), '<testsuite name="s"><testcase name="works"/></testsuite>');
  write(join(reports, "TEST-cut.xml"), '<testsuite name="s"><testcase name="first"/><testcase name="sec');
  executor.processes[0]?.end();
  await finished(id);

  assert.equal(await statusOf(id), "ERROR");
  assert.match((await getExecutionJob(INITIAL_WORKSPACE, id))?.error ?? "", /1 result file\(s\) are damaged.*TEST-cut\.xml/);
  assert.match(await logOf(id), /Damaged result file TEST-cut\.xml: invalid XML/);
});

const step = { executable: "/tools/uv", arguments: ["venv"], workingDirectory: "/tools", environment: {} };

test("the tools are prepared before the command, which finds them first", async () => {
  const { executor, start } = setup(2, [{
    prepare: async (_project, _plan, context) => { await context.run(step); return { path: ["/tools/bin"], variables: { JAVA_HOME: "/tools/java" } }; },
  }]);
  const { job } = await start(project("web"));

  await until(() => executor.processes.length === 1, "the preparation");
  assert.deepEqual([await statusOf(job.id), (await getExecutionJob(INITIAL_WORKSPACE, job.id))?.command], ["RUNNING", undefined], "it runs without its command yet");
  executor.processes[0]?.end();

  await until(() => executor.processes.length === 2, "the command");
  const { environment } = executor.processes[1] ?? assert.fail();
  assert.ok(environment.PATH?.startsWith("/tools/bin"));
  assert.equal(environment.JAVA_HOME, "/tools/java");
  executor.processes[1]?.end();
  await finished(job.id);
  assert.match(await logOf(job.id), /Preparing: uv venv/);
});

test("when the tools cannot be prepared it ends in ERROR, without running the command", async () => {
  const { executor, start } = setup(2, [{ prepare: async (_project, _plan, context) => { await context.run(step); return undefined; } }]);
  const { job } = await start(project("web"));
  await until(() => executor.processes.length === 1, "the preparation");
  executor.processes[0]?.end(2);
  await finished(job.id);

  const saved = await getExecutionJob(INITIAL_WORKSPACE, job.id);
  assert.equal(saved?.status, "ERROR");
  assert.match(saved?.error ?? "", /"uv venv" failed with code 2/);
  assert.equal(executor.processes.length, 1);
});

test("it can be stopped while its tools are prepared", async () => {
  const { executor, service, start } = setup(2, [{ prepare: async (_project, _plan, context) => { await context.run(step); return undefined; } }]);
  const { job } = await start(project("web"));
  await until(() => executor.processes.length === 1, "the preparation");
  await service.requestCancellation(job.id);
  await finished(job.id);
  assert.equal(await statusOf(job.id), "CANCELLED");
  assert.deepEqual([executor.processes.length, executor.processes[0]?.killed.length], [1, 1]);
});
