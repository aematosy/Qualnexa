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
  appendExecutionOutput,
  getExecutionJob,
  INTERRUPTED_EXECUTION_MESSAGE,
  LOG_FLUSH_INTERVAL_MS,
  recoverInterruptedExecutions,
  resetExecutionMemory,
  saveExecutionJob,
} from "./execution-store.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

let current: ReturnType<typeof useTempDatabase> | undefined;

afterEach(() => {
  resetExecutionMemory();
  current?.dispose();
  current = undefined;
});

/** Simulates a backend restart: memory is lost, the database file stays. */
function restart(): void {
  resetExecutionMemory();
  current?.reopen();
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
    trigger: "MANUAL",
    stdout: "",
    stderr: "",
    artifacts: [],
    ...overrides,
  };
}

function storedStdout(
  id: string,
): string {
  const row =
    getDatabase()
      .prepare("SELECT data FROM executions WHERE id = ?")
      .get(id) as { data: string };

  return (JSON.parse(row.data) as ExecutionJob).stdout;
}

test("a finished execution reads the same after a restart", () => {
  current = useTempDatabase();

  const finished =
    job("e1", "FAILED", {
      startedAt: "2026-12-05T10:00:00.000Z",
      finishedAt: "2026-12-05T10:01:00.000Z",
      durationMs: 60000,
      exitCode: 1,
      stdout: "out",
      stderr: "err",
      command: "mvn -B test",
      result: { total: 2, passed: 1, failed: 1, skipped: 0, flaky: 0, source: "junit-xml" },
      artifacts: [{ name: "report.zip", relativePath: "report.zip", sizeBytes: 10 }],
    });

  saveExecutionJob(job("e1", "QUEUED"));
  saveExecutionJob(finished);

  restart();

  assert.deepEqual(getExecutionJob("e1"), finished);
  assert.equal(getExecutionJob("missing"), undefined);
});

test("output is visible at once but written at most once per interval", () => {
  current = useTempDatabase();

  const t0 = 1_000_000;

  saveExecutionJob(job("e2", "RUNNING"), t0);

  appendExecutionOutput("e2", { stream: "stdout", text: "a" }, t0 + 10);
  appendExecutionOutput("e2", { stream: "stdout", text: "b" }, t0 + 20);
  appendExecutionOutput("e2", { stream: "stderr", text: "x" }, t0 + 30);

  assert.equal(getExecutionJob("e2")?.stdout, "ab");
  assert.equal(getExecutionJob("e2")?.stderr, "x");
  assert.equal(storedStdout("e2"), "", "not written before the interval");

  appendExecutionOutput("e2", { stream: "stdout", text: "c" }, t0 + LOG_FLUSH_INTERVAL_MS);

  assert.equal(storedStdout("e2"), "abc", "written once the interval elapsed");
});

test("output followed by silence still reaches the disk", async () => {
  current = useTempDatabase();

  saveExecutionJob(job("e3", "RUNNING"));
  appendExecutionOutput("e3", { stream: "stdout", text: "last line" });

  assert.equal(storedStdout("e3"), "");

  await new Promise((resolve) => setTimeout(resolve, LOG_FLUSH_INTERVAL_MS + 200));

  assert.equal(storedStdout("e3"), "last line");
});

test("startup recovery marks only active executions as ERROR", () => {
  current = useTempDatabase();

  const statuses: ExecutionJobStatus[] =
    ["QUEUED", "RUNNING", "PASSED", "FAILED", "ERROR", "CANCELLED", "TIMEOUT"];

  for (const status of statuses) {
    saveExecutionJob(
      job(status, status, {
        startedAt: "2026-12-05T10:00:00.000Z",
        stdout: `logs of ${status}`,
      }),
    );
  }

  restart();

  const recovered =
    recoverInterruptedExecutions(
      new Date("2026-12-05T10:05:00.000Z").getTime(),
    );

  assert.equal(recovered, 2);

  for (const status of ["QUEUED", "RUNNING"] as const) {
    const recoveredJob = getExecutionJob(status);

    assert.equal(recoveredJob?.status, "ERROR");
    assert.equal(recoveredJob?.error, INTERRUPTED_EXECUTION_MESSAGE);
    assert.equal(recoveredJob?.finishedAt, "2026-12-05T10:05:00.000Z");
    assert.equal(recoveredJob?.stdout, `logs of ${status}`);
  }

  for (const status of ["PASSED", "FAILED", "ERROR", "CANCELLED", "TIMEOUT"] as const) {
    assert.equal(getExecutionJob(status)?.status, status);
    assert.equal(getExecutionJob(status)?.error, undefined);
  }

  assert.equal(recoverInterruptedExecutions(), 0, "idempotent");
});
