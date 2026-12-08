import type {
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionListPage,
  ExecutionPlan,
  ExecutionSummary,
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
         (id, project_id, status, trigger, created_at, started_at, finished_at, data, branch, commit_sha, environment, external_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         status = excluded.status,
         trigger = excluded.trigger,
         started_at = excluded.started_at,
         finished_at = excluded.finished_at,
         data = excluded.data,
         branch = excluded.branch,
         commit_sha = excluded.commit_sha,
         environment = excluded.environment,
         external_id = excluded.external_id`,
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
      job.ci?.branch ?? null,
      job.ci?.commit ?? null,
      job.environment ?? null,
      job.ci?.externalId ?? null,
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

export interface ExecutionListFilters {
  projectId?: string | undefined;
  statuses?: ExecutionJobStatus[] | undefined;
  branch?: string | undefined;
  environment?: string | undefined;
  trigger?: ExecutionJob["trigger"] | undefined;
}

interface HistoryCursor {
  createdAt: string;
  id: string;
}

export class InvalidCursorError extends Error {}

function encodeCursor(
  cursor: HistoryCursor,
): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(
  value: string,
): HistoryCursor {
  try {
    const parsed =
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<HistoryCursor>;

    if (
      typeof parsed.createdAt === "string" &&
      typeof parsed.id === "string"
    ) {
      return {
        createdAt: parsed.createdAt,
        id: parsed.id,
      };
    }
  } catch {
    // Fall through to the error below.
  }

  throw new InvalidCursorError(
    "Invalid cursor.",
  );
}

function toSummary(
  job: ExecutionJob,
  createdAt: string,
): ExecutionSummary {
  return {
    id: job.id,
    projectId: job.projectId,
    projectName: job.projectName,
    frameworks: job.frameworks,
    ci: job.ci,
    environment: job.environment,
    selection: job.selection,
    plannedTestCount: job.plannedTestCount,
    status: job.status,
    trigger: job.trigger,
    createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    durationMs: job.durationMs,
    exitCode: job.exitCode,
    result: job.result,
    error: job.error,
    artifactCount: job.artifacts.length,
  };
}

/**
 * Execution history, newest first. Keyset pagination on (created_at, id)
 * keeps pages stable while new executions are created. Throws
 * InvalidCursorError for a cursor this function did not produce.
 */
export function listExecutions(
  filters: ExecutionListFilters,
  limit: number,
  cursor?: string | undefined,
): ExecutionListPage {

  const conditions: string[] = [];
  const parameters: string[] = [];

  if (filters.projectId) {
    conditions.push("project_id = ?");
    parameters.push(filters.projectId);
  }

  if (filters.statuses && filters.statuses.length > 0) {
    conditions.push(`status IN (${filters.statuses.map(() => "?").join(", ")})`);
    parameters.push(...filters.statuses);
  }

  if (filters.trigger) {
    conditions.push("trigger = ?");
    parameters.push(filters.trigger);
  }

  if (filters.branch) {
    conditions.push("branch = ?");
    parameters.push(filters.branch);
  }

  if (filters.environment) {
    // Executions stored before the column existed keep it only in their JSON.
    conditions.push("COALESCE(environment, json_extract(data, '$.environment')) = ?");
    parameters.push(filters.environment);
  }

  if (cursor) {
    const after =
      decodeCursor(cursor);

    conditions.push("(created_at < ? OR (created_at = ? AND id < ?))");
    parameters.push(after.createdAt, after.createdAt, after.id);
  }

  const rows =
    getDatabase()
      .prepare(
        `SELECT id, created_at, data FROM executions
         ${conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : ""}
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
      )
      .all(...parameters, limit + 1) as { id: string; created_at: string; data: string }[];

  const page =
    rows.slice(0, limit);

  const items =
    page.map(
      (row) =>
        toSummary(
          // Running executions are served from memory, like getExecutionJob.
          activeJobs.get(row.id) ??
            withDerivedStatus(JSON.parse(row.data) as ExecutionJob),
          row.created_at,
        ),
    );

  const last =
    page.at(-1);

  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({
            createdAt: last.created_at,
            id: last.id,
          })
        : undefined,
  };
}

/** An execution with the time it was created (the analytics reference date). */
export interface StoredExecution {
  job: ExecutionJob;
  createdAt: string;
}

function toStoredExecution(
  row: { id: string; created_at: string; data: string },
): StoredExecution {
  return {
    // Running executions are served from memory, like getExecutionJob.
    job:
      activeJobs.get(row.id) ??
        withDerivedStatus(JSON.parse(row.data) as ExecutionJob),
    createdAt: row.created_at,
  };
}

/** Executions created at or after `sinceIso`, newest first. */
export function listExecutionsCreatedSince(
  sinceIso: string,
): StoredExecution[] {

  const rows =
    getDatabase()
      .prepare(
        `SELECT id, created_at, data FROM executions
         WHERE created_at >= ?
         ORDER BY created_at DESC, id DESC`,
      )
      .all(sinceIso) as { id: string; created_at: string; data: string }[];

  return rows.map(toStoredExecution);
}

/** Executions of one project (or all) created at or after `sinceIso`, newest first. */
export function listProjectExecutionsSince(
  projectId: string | undefined,
  sinceIso: string,
): StoredExecution[] {
  const rows = (projectId
    ? getDatabase().prepare(`SELECT id, created_at, data FROM executions WHERE project_id = ? AND created_at >= ? ORDER BY created_at DESC, id DESC`).all(projectId, sinceIso)
    : getDatabase().prepare(`SELECT id, created_at, data FROM executions WHERE created_at >= ? ORDER BY created_at DESC, id DESC`).all(sinceIso)) as { id: string; created_at: string; data: string }[];
  return rows.map(toStoredExecution);
}

/** The most recent execution of each project, whenever it happened. */
export function listLatestExecutionPerProject(): StoredExecution[] {

  const rows =
    getDatabase()
      .prepare(
        `SELECT e.id, e.created_at, e.data FROM executions e
         WHERE e.id = (
           SELECT i.id FROM executions i
           WHERE i.project_id = e.project_id
           ORDER BY i.created_at DESC, i.id DESC
           LIMIT 1
         )`,
      )
      .all() as { id: string; created_at: string; data: string }[];

  return rows.map(toStoredExecution);
}

/** Executions QUEUED or RUNNING in this backend process. */
export function listActiveExecutionJobs(): ExecutionJob[] {
  return [...activeJobs.values()];
}

/** The execution a CI publication already created, by its external id. */
export function findExecutionByExternalId(
  projectId: string,
  externalId: string,
): ExecutionJob | undefined {
  const row = getDatabase()
    .prepare("SELECT data FROM executions WHERE project_id = ? AND external_id = ?")
    .get(projectId, externalId) as { data: string } | undefined;

  return row ? withDerivedStatus(JSON.parse(row.data) as ExecutionJob) : undefined;
}

/** Distinct branches and environments seen in the history (for filters). */
export function listExecutionFacets(
  projectId?: string | undefined,
): { branches: string[]; environments: string[] } {
  const where = projectId ? "WHERE project_id = ?" : "";
  const parameters = projectId ? [projectId] : [];
  const db = getDatabase();
  const branches = db.prepare(`SELECT DISTINCT branch AS value FROM executions ${where} ${where ? "AND" : "WHERE"} branch IS NOT NULL ORDER BY branch`).all(...parameters) as { value: string }[];
  const environments = db.prepare(`SELECT DISTINCT COALESCE(environment, json_extract(data, '$.environment')) AS value FROM executions ${where} ORDER BY value`).all(...parameters) as { value: string | null }[];

  return {
    branches: branches.map((row) => row.value),
    environments: environments.flatMap((row) => (row.value ? [row.value] : [])),
  };
}

/** Test helper: forget in-memory state, as a backend restart would. */
export function resetExecutionMemory(): void {
  activeJobs.clear();
  plans.clear();
}
