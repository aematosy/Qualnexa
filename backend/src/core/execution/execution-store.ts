import type {
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionPlan,
} from "./model.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

import {
  withDerivedStatus,
} from "./execution-status.js";

import {
  appendLogEntries,
  closeLogs,
  flushLogs,
} from "./execution-log-store.js";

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

// Active executions are served from memory; disk is the source of truth
// for everything else. Logs live in execution-log-store.
const activeJobs =
  new Map<
    string,
    ExecutionJob
  >();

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

export function isActiveStatus(
  status: ExecutionJobStatus,
): boolean {
  return ACTIVE_STATUSES.has(status);
}

/**
 * Stores an execution and writes it to disk immediately, together with
 * any pending log entries. Call it on every state change.
 */
export function saveExecutionJob(
  input: ExecutionJob,
  now: number = Date.now(),
): void {

  // lifecycleStatus / testResultStatus always follow `status` and `result`.
  const job =
    withDerivedStatus(input);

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

  if (isActiveStatus(job.status)) {
    activeJobs.set(
      job.id,
      job,
    );

    flushLogs(job.id);
  } else {
    activeJobs.delete(job.id);
    closeLogs(job.id);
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

  // Executions stored before 0.6.0 lack the derived fields.
  return row
    ? withDerivedStatus(JSON.parse(row.data) as ExecutionJob)
    : undefined;
}

/**
 * Marks as ERROR every execution left QUEUED or RUNNING by a previous
 * backend process, closing its log with a `system` entry. Must run at
 * startup, before any execution starts. Returns how many were recovered.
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

    appendLogEntries(
      job.id,
      [
        {
          stream: "system",
          text: `Finished: ERROR — ${INTERRUPTED_EXECUTION_MESSAGE}`,
        },
      ],
      now,
    );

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

/** Most recent executions first (used by the dashboard sections). */
export function listExecutionJobs(
  limit = 500,
): ExecutionJob[] {

  const rows =
    getDatabase()
      .prepare(
        "SELECT id, data FROM executions ORDER BY created_at DESC, id DESC LIMIT ?",
      )
      .all(limit) as { id: string; data: string }[];

  return rows.map(
    (row) =>
      activeJobs.get(row.id) ??
        withDerivedStatus(JSON.parse(row.data) as ExecutionJob),
  );
}

/** Test helper: forget in-memory state, as a backend restart would. */
export function resetExecutionMemory(): void {
  activeJobs.clear();
  plans.clear();
}
