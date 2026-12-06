import type {
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionPlan,
  ProcessOutputChunk,
} from "./model.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

/** Running executions write their logs to disk at most this often. */
export const LOG_FLUSH_INTERVAL_MS = 2000;

const ACTIVE_STATUSES =
  new Set<ExecutionJobStatus>([
    "QUEUED",
    "RUNNING",
  ]);

export const INTERRUPTED_EXECUTION_MESSAGE =
  "The backend stopped while this execution was running.";

// Plans are short-lived: they stay in memory and are not persisted.
const plans =
  new Map<
    string,
    ExecutionPlan
  >();

// Active executions are served from memory so polling sees new output
// immediately; disk is the source of truth for everything else.
const activeJobs =
  new Map<
    string,
    ExecutionJob
  >();

const lastFlushAt =
  new Map<string, number>();

const pendingFlushes =
  new Map<string, NodeJS.Timeout>();

export function saveExecutionPlan(
  plan: ExecutionPlan,
): void {
  plans.set(
    plan.id,
    plan,
  );
}

export function getExecutionPlan(
  id: string,
): ExecutionPlan | undefined {
  return plans.get(id);
}

function cancelPendingFlush(
  jobId: string,
): void {

  const timer =
    pendingFlushes.get(jobId);

  if (timer) {
    clearTimeout(timer);
    pendingFlushes.delete(jobId);
  }
}

function writeJob(
  job: ExecutionJob,
  now: number,
): void {

  getDatabase()
    .prepare(
      `INSERT INTO executions
         (id, project_id, status, trigger, created_at, started_at, finished_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         status = excluded.status,
         trigger = excluded.trigger,
         started_at = excluded.started_at,
         finished_at = excluded.finished_at,
         data = excluded.data`,
    )
    .run(
      job.id,
      job.projectId,
      job.status,
      job.trigger,
      new Date(now).toISOString(),
      job.startedAt ?? null,
      job.finishedAt ?? null,
      JSON.stringify(job),
    );

  lastFlushAt.set(
    job.id,
    now,
  );
}

/**
 * Stores an execution and writes it to disk immediately. Use it for every
 * state change; use appendExecutionOutput for log output.
 */
export function saveExecutionJob(
  job: ExecutionJob,
  now: number = Date.now(),
): void {

  cancelPendingFlush(job.id);

  writeJob(
    job,
    now,
  );

  if (ACTIVE_STATUSES.has(job.status)) {
    activeJobs.set(
      job.id,
      job,
    );
  } else {
    activeJobs.delete(job.id);
    lastFlushAt.delete(job.id);
  }
}

/**
 * Appends process output to an active execution. Readers see it at once;
 * it is written to disk at most every LOG_FLUSH_INTERVAL_MS, and a trailing
 * write makes sure output followed by silence also reaches the disk.
 */
export function appendExecutionOutput(
  jobId: string,
  chunk: ProcessOutputChunk,
  now: number = Date.now(),
): void {

  const current =
    activeJobs.get(jobId);

  if (!current) {
    return;
  }

  const updated: ExecutionJob = {
    ...current,

    stdout:
      chunk.stream === "stdout"
        ? current.stdout + chunk.text
        : current.stdout,

    stderr:
      chunk.stream === "stderr"
        ? current.stderr + chunk.text
        : current.stderr,
  };

  activeJobs.set(
    jobId,
    updated,
  );

  const elapsed =
    now - (lastFlushAt.get(jobId) ?? 0);

  if (elapsed >= LOG_FLUSH_INTERVAL_MS) {
    cancelPendingFlush(jobId);
    writeJob(updated, now);
    return;
  }

  if (!pendingFlushes.has(jobId)) {
    const timer =
      setTimeout(
        () => {
          pendingFlushes.delete(jobId);

          const latest =
            activeJobs.get(jobId);

          if (latest) {
            writeJob(latest, Date.now());
          }
        },
        LOG_FLUSH_INTERVAL_MS - elapsed,
      );

    // Never keep the process alive just to flush logs.
    timer.unref();

    pendingFlushes.set(
      jobId,
      timer,
    );
  }
}

export function getExecutionJob(
  id: string,
): ExecutionJob | undefined {

  const active =
    activeJobs.get(id);

  if (active) {
    return active;
  }

  const row =
    getDatabase()
      .prepare(
        "SELECT data FROM executions WHERE id = ?",
      )
      .get(id) as { data: string } | undefined;

  return row
    ? JSON.parse(row.data) as ExecutionJob
    : undefined;
}

/**
 * Marks as ERROR every execution left QUEUED or RUNNING by a previous
 * backend process. Must run at startup, before any execution starts.
 * Returns how many executions were recovered.
 */
export function recoverInterruptedExecutions(
  now: number = Date.now(),
): number {

  const rows =
    getDatabase()
      .prepare(
        "SELECT data FROM executions WHERE status IN ('QUEUED', 'RUNNING')",
      )
      .all() as { data: string }[];

  const finishedAt =
    new Date(now).toISOString();

  for (const row of rows) {
    const job =
      JSON.parse(row.data) as ExecutionJob;

    saveExecutionJob(
      {
        ...job,

        status:
          "ERROR",

        finishedAt,

        durationMs:
          job.startedAt
            ? now - new Date(job.startedAt).getTime()
            : undefined,

        error:
          INTERRUPTED_EXECUTION_MESSAGE,
      },
      now,
    );
  }

  return rows.length;
}

/** Test helper: forget in-memory state, as a backend restart would. */
export function resetExecutionMemory(): void {

  for (const timer of pendingFlushes.values()) {
    clearTimeout(timer);
  }

  pendingFlushes.clear();
  lastFlushAt.clear();
  activeJobs.clear();
  plans.clear();
}
