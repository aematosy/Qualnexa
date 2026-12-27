import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import type {
  ExecutionJob,
  ExecutionJobStatus,
} from "./model.js";

import {
  getExecutionJob,
  InvalidCursorError,
  listActiveExecutionJobs,
  listExecutions,
  listExecutionsCreatedSince,
  listLatestExecutionPerProject,
  INTERRUPTED_EXECUTION_MESSAGE,
  recoverInterruptedExecutions,
  resetExecutionMemory,
  saveExecutionJob,
} from "./execution-store.js";

import {
  appendLogEntries,
  readLogEntries,
  flushLogs,
  resetLogMemory,
} from "./execution-log-store.js";

import {
  one,
} from "../../infrastructure/persistence/database.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;

afterEach(async () => {
  resetExecutionMemory();
  resetLogMemory();
  await current?.dispose();
  current = undefined;
});

/** Simulates a backend restart: memory is lost, the database file stays. */
function restart(): void {
  resetExecutionMemory();
  resetLogMemory();
}

function job(
  id: string,
  status: ExecutionJobStatus,
  overrides: Partial<ExecutionJob> = {},
): ExecutionJob {
  return {
    id,
    planId: "plan",
    projectId: "project",
    projectName: "Project",
    frameworks: ["Karate"],
    status,
    lifecycleStatus: "QUEUED",
    trigger: "MANUAL",
    artifacts: [],
    ...overrides,
  };
}

async function storedLogCount(
  id: string,
): Promise<number> {
  return (await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM execution_logs WHERE execution_id = ?", id))?.n ?? 0;
}

test("a finished execution reads the same after a restart", async () => {
  current = await useTempDatabase();

  const finished =
    job("e1", "FAILED", {
      startedAt: "2026-12-05T10:00:00.000Z",
      finishedAt: "2026-12-05T10:01:00.000Z",
      durationMs: 60000,
      exitCode: 1,
      command: "mvn -B test",
      result: { total: 2, passed: 1, failed: 1, skipped: 0, flaky: 0, source: "junit-xml", tests: [], failures: [] },
      artifacts: [{ name: "report.zip", relativePath: "report.zip", sizeBytes: 10 }],
    });

  await saveExecutionJob(job("e1", "QUEUED"));
  await saveExecutionJob(finished);

  restart();

  // Derived fields are filled in on save.
  assert.deepEqual(await getExecutionJob(INITIAL_WORKSPACE, "e1"), { ...finished, lifecycleStatus: "COMPLETED", testResultStatus: "FAILED" });
  assert.equal(await getExecutionJob(INITIAL_WORKSPACE, "missing"), undefined);
});

test("every state change writes pending log entries", async () => {
  current = await useTempDatabase();

  await saveExecutionJob(job("e2", "QUEUED"));
  appendLogEntries("e2", [{ stream: "stdout", text: "a" }], 1_000_000);
  await flushLogs("e2");
  appendLogEntries("e2", [{ stream: "stdout", text: "b" }], 1_000_010);
  assert.equal(await storedLogCount("e2"), 1, "second entry still pending");

  await saveExecutionJob(job("e2", "RUNNING"));
  assert.equal(await storedLogCount("e2"), 2);

  appendLogEntries("e2", [{ stream: "stdout", text: "c" }], 1_000_020);
  await saveExecutionJob(job("e2", "PASSED"));
  assert.equal(await storedLogCount("e2"), 3);
});

test("startup recovery marks only active executions as ERROR and closes their log", async () => {
  current = await useTempDatabase();

  const statuses: ExecutionJobStatus[] =
    ["QUEUED", "RUNNING", "PASSED", "FAILED", "ERROR", "CANCELLED", "TIMEOUT"];

  for (const status of statuses) {
    await saveExecutionJob(job(status, status, { startedAt: "2026-12-05T10:00:00.000Z" }));
    appendLogEntries(status, [{ stream: "stdout", text: `logs of ${status}` }]);
    await saveExecutionJob(job(status, status, { startedAt: "2026-12-05T10:00:00.000Z" }));
  }

  restart();

  const recovered =
    await recoverInterruptedExecutions(
      new Date("2026-12-05T10:05:00.000Z").getTime(),
    );

  assert.equal(recovered, 2);

  for (const status of ["QUEUED", "RUNNING"] as const) {
    const recoveredJob = await getExecutionJob(INITIAL_WORKSPACE, status);

    assert.equal(recoveredJob?.status, "ERROR");
    assert.equal(recoveredJob?.error, INTERRUPTED_EXECUTION_MESSAGE);
    assert.equal(recoveredJob?.finishedAt, "2026-12-05T10:05:00.000Z");
    assert.equal(recoveredJob?.durationMs, 5 * 60 * 1000);

    assert.deepEqual(
      (await readLogEntries(status, 0, 10)).entries.map((entry) => [entry.stream, entry.text]),
      [
        ["stdout", `logs of ${status}`],
        ["system", `Finished: ERROR — ${INTERRUPTED_EXECUTION_MESSAGE}`],
      ],
    );
  }

  for (const status of ["PASSED", "FAILED", "ERROR", "CANCELLED", "TIMEOUT"] as const) {
    assert.equal((await getExecutionJob(INITIAL_WORKSPACE, status))?.status, status);
    assert.equal((await getExecutionJob(INITIAL_WORKSPACE, status))?.error, undefined);
    assert.equal((await readLogEntries(status, 0, 10)).entries.length, 1);
  }

  assert.equal(await recoverInterruptedExecutions(), 0, "idempotent");
});

test("history is newest first, filterable by project and statuses, without logs", async () => {
  current = await useTempDatabase();

  const t0 = Date.UTC(2026, 11, 6, 9, 0, 0);
  await saveExecutionJob(job("a", "PASSED", { projectId: "p1" }), t0);
  await saveExecutionJob(job("b", "FAILED", { projectId: "p2", selection: { type: "ALL" }, plannedTestCount: 3 }), t0 + 1000);
  await saveExecutionJob(job("c", "ERROR", { projectId: "p1", artifacts: [{ name: "r.zip", relativePath: "r.zip", sizeBytes: 1 }] }), t0 + 2000);
  await saveExecutionJob(job("d", "RUNNING", { projectId: "p1" }), t0 + 3000);
  appendLogEntries("d", [{ stream: "stdout", text: "secret log line" }]);

  assert.deepEqual((await listExecutions(INITIAL_WORKSPACE, {}, 50)).items.map((item) => item.id), ["d", "c", "b", "a"]);
  assert.deepEqual((await listExecutions(INITIAL_WORKSPACE, { projectId: "p1" }, 50)).items.map((item) => item.id), ["d", "c", "a"]);
  assert.deepEqual((await listExecutions(INITIAL_WORKSPACE, { statuses: ["FAILED", "ERROR"] }, 50)).items.map((item) => item.id), ["c", "b"]);
  assert.deepEqual((await listExecutions(INITIAL_WORKSPACE, { projectId: "p1", statuses: ["RUNNING"] }, 50)).items.map((item) => item.id), ["d"]);

  const [running, errored] = (await listExecutions(INITIAL_WORKSPACE, { projectId: "p1" }, 2)).items;
  assert.equal(running?.status, "RUNNING");
  assert.equal(running?.createdAt, new Date(t0 + 3000).toISOString());
  assert.equal(errored?.artifactCount, 1);
  assert.ok(!JSON.stringify(await listExecutions(INITIAL_WORKSPACE, {}, 50)).includes("secret log line"), "no logs in summaries");

  const failed = (await listExecutions(INITIAL_WORKSPACE, { statuses: ["FAILED"] }, 50)).items[0];
  assert.deepEqual([failed?.selection, failed?.plannedTestCount], [{ type: "ALL" }, 3]);
});

test("summaries carry the counts of the results, not every test", async () => {
  current = await useTempDatabase();
  const counts = { total: 1, passed: 0, failed: 1, skipped: 0, flaky: 0, source: "junit-xml" };
  await saveExecutionJob(job("a", "FAILED", {
    result: { ...counts, tests: [{ id: "t", name: "t", suite: "s", status: "FAILED", tags: [] }], failures: [] },
  } as Partial<ExecutionJob>));

  assert.deepEqual((await listExecutions(INITIAL_WORKSPACE, {}, 10)).items[0]?.result, counts);
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, "a"))?.result?.tests.length, 1, "the execution keeps them");
});

test("cursor pages return every execution once, even with ties and new executions", async () => {
  current = await useTempDatabase();

  const t0 = Date.UTC(2026, 11, 6, 9, 0, 0);
  for (let index = 0; index < 7; index += 1) {
    // Pairs share created_at to exercise the id tie-breaker.
    await saveExecutionJob(job(`e${index}`, "PASSED"), t0 + Math.floor(index / 2) * 1000);
  }

  const seen: string[] = [];
  let page = await listExecutions(INITIAL_WORKSPACE, {}, 3);
  seen.push(...page.items.map((item) => item.id));

  // A new execution between pages must not shift or repeat anything.
  await saveExecutionJob(job("newer", "QUEUED"), t0 + 60_000);

  while (page.nextCursor) {
    page = await listExecutions(INITIAL_WORKSPACE, {}, 3, page.nextCursor);
    seen.push(...page.items.map((item) => item.id));
  }

  assert.deepEqual(seen, ["e6", "e5", "e4", "e3", "e2", "e1", "e0"]);
  assert.equal((await listExecutions(INITIAL_WORKSPACE, {}, 100)).nextCursor, undefined);
  await assert.rejects(() => listExecutions(INITIAL_WORKSPACE, {}, 3, "not-a-cursor"), InvalidCursorError);
});

test("analytics reads: executions since a date, latest per project and active ones", async () => {
  current = await useTempDatabase();

  const day = (n: number) => Date.parse(`2026-12-0${n}T12:00:00.000Z`);

  await saveExecutionJob(job("old", "PASSED", { projectId: "a" }), day(1));
  await saveExecutionJob(job("a-new", "FAILED", { projectId: "a" }), day(4));
  await saveExecutionJob(job("b-run", "RUNNING", { projectId: "b" }), day(5));

  assert.deepEqual(
    (await listExecutionsCreatedSince(INITIAL_WORKSPACE, "2026-12-03T00:00:00.000Z")).map((item) => [item.job.id, item.createdAt]),
    [["b-run", "2026-12-05T12:00:00.000Z"], ["a-new", "2026-12-04T12:00:00.000Z"]],
  );

  assert.deepEqual(
    (await listLatestExecutionPerProject(INITIAL_WORKSPACE)).map((item) => item.job.id).sort(),
    ["a-new", "b-run"],
  );

  assert.deepEqual((await listActiveExecutionJobs(INITIAL_WORKSPACE)).map((item) => item.id), ["b-run"]);
});

test("a finished execution never goes back to an earlier state", async () => {
  current = await useTempDatabase();
  await saveExecutionJob(job("late", "QUEUED"));
  await Promise.all([saveExecutionJob(job("late", "PASSED")), saveExecutionJob(job("late", "RUNNING"))]);
  restart();
  await saveExecutionJob(job("late", "RUNNING"));
  restart();
  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, "late"))?.status, "PASSED");
});
