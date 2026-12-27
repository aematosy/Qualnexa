import type {
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionListPage,
  ExecutionPlan,
  ExecutionSummary,
} from "./model.js";

import {
  all,
  one,
  run,
  whenAvailable,
} from "../../infrastructure/persistence/database.js";

import {
  workspaceOfProject,
} from "../project/project-store.js";

import {
  INITIAL_WORKSPACE,
  type WorkspaceId,
} from "../workspaces/workspace.js";

import {
  filesSize,
} from "../workspaces/limits.js";

import {
  withDerivedStatus,
} from "./execution-status.js";

import {
  appendLogEntries,
  closeLogs,
  discardLogs,
  flushLogs,
  resumeLogs,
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

// Active executions, and finished ones until the database confirms them, are
// served from memory; the database is the source of truth for everything else.
// Logs live in execution-log-store.
const liveJobs =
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

/** A plan of a project of that space. */
export async function getExecutionPlan(
  workspace: WorkspaceId,
  id: string,
): Promise<ExecutionPlan | undefined> {
  const plan = plans.get(id);
  return plan && await workspaceOfProject(plan.projectId) === workspace ? plan : undefined;
}

export function isActiveStatus(
  status: ExecutionJobStatus,
): boolean {
  return ACTIVE_STATUSES.has(status);
}

let version = 0;

/** Changes whenever an execution does. */
export function executionsVersion(): number {
  return version;
}

/** What lists need: the tests of an execution may be megabytes. */
function withoutTests(job: ExecutionJob): string {
  return JSON.stringify(job.result ? { ...job, result: { ...job.result, tests: [], failures: [] } } : job);
}

/** Writes in progress: the ones of an execution run in order. */
const writes =
  new Map<string, Promise<void>>();

async function writeExecution(
  job: ExecutionJob,
  now: number,
): Promise<void> {

  // A final state never goes back to an earlier one, whoever writes last.
  // It is of the space of its project, and stays there.
  await run(
    `INSERT INTO executions
       (id, project_id, status, trigger, created_at, started_at, finished_at, data, branch, commit_sha, environment, external_id, summary, files_bytes, workspace_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT workspace_id FROM projects WHERE id = ?), ?))
     ON CONFLICT (id) DO UPDATE SET
       status = excluded.status,
       trigger = excluded.trigger,
       started_at = excluded.started_at,
       finished_at = excluded.finished_at,
       data = excluded.data,
       branch = excluded.branch,
       commit_sha = excluded.commit_sha,
       environment = excluded.environment,
       external_id = excluded.external_id,
       summary = excluded.summary,
       files_bytes = excluded.files_bytes
     WHERE executions.status IN ('QUEUED', 'RUNNING')
       OR excluded.status NOT IN ('QUEUED', 'RUNNING')`,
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
    withoutTests(job),
    filesSize(job.artifacts),
    job.projectId,
    INITIAL_WORKSPACE,
  );

  if (isActiveStatus(job.status)) {
    await flushLogs(job.id);
  } else {
    await closeLogs(job.id);
  }
}

/**
 * Stores an execution together with its pending log entries. Call it on
 * every state change; the new state can be read at once, and the promise
 * resolves when the database has it. A new execution fails if the database
 * does not answer; one already in progress waits until it is back. Returns
 * the execution as it was stored.
 */
export async function saveExecutionJob(
  input: ExecutionJob,
  now: number = Date.now(),
): Promise<ExecutionJob> {

  // lifecycleStatus / testResultStatus always follow `status` and `result`.
  const job =
    withDerivedStatus(input);

  const known =
    liveJobs.get(job.id);

  if (known && !isActiveStatus(known.status) && isActiveStatus(job.status)) {
    return known;
  }

  liveJobs.set(
    job.id,
    job,
  );
  version += 1;

  const writing =
    (writes.get(job.id) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => (known ? whenAvailable(() => writeExecution(job, now)) : writeExecution(job, now)));

  writes.set(
    job.id,
    writing,
  );

  try {
    await writing;
    return job;
  } catch (error) {
    if (!known) {
      liveJobs.delete(job.id);
      discardLogs(job.id);
    }
    throw error;
  } finally {
    if (writes.get(job.id) === writing) writes.delete(job.id);
    if (!isActiveStatus(job.status) && liveJobs.get(job.id) === job) liveJobs.delete(job.id);
    version += 1;
  }
}

/** Resolves when everything saved so far has been written. */
export async function pendingExecutionWrites(): Promise<void> {
  await Promise.allSettled(writes.values());
}

/** An execution of this backend process, without asking the database. */
export function getLiveExecutionJob(
  id: string,
): ExecutionJob | undefined {
  return liveJobs.get(id);
}

/** An execution of that space; one of another does not exist for it. */
export async function getExecutionJob(
  workspace: WorkspaceId,
  id: string,
): Promise<ExecutionJob | undefined> {
  const live =
    liveJobs.get(id);

  if (live) {
    return await workspaceOfProject(live.projectId) === workspace ? live : undefined;
  }

  return parsedJob(await one<{ data: string }>("SELECT data FROM executions WHERE id = ? AND workspace_id = ?", id, workspace));
}

/** For work without a session, or after having checked who asks. Never for an id that comes in a request. */
export async function getExecutionJobOfAnySpace(
  id: string,
): Promise<ExecutionJob | undefined> {
  return liveJobs.get(id) ?? parsedJob(await one<{ data: string }>("SELECT data FROM executions WHERE id = ?", id));
}

// Executions stored before 0.6.0 lack the derived fields.
function parsedJob(
  row: { data: string } | undefined,
): ExecutionJob | undefined {
  return row
    ? withDerivedStatus(JSON.parse(row.data) as ExecutionJob)
    : undefined;
}

/**
 * Marks as ERROR every execution left QUEUED or RUNNING by a previous
 * backend process, closing its log with a `system` entry. Must run at
 * startup, before any execution starts. Returns how many were recovered.
 *
 * Those of a connected computer or of GitHub did not stop with this process:
 * they go back to memory and whoever runs them says what became of them.
 */
export async function recoverInterruptedExecutions(
  now: number = Date.now(),
): Promise<number> {

  const rows =
    await all("SELECT data FROM executions WHERE status IN ('QUEUED', 'RUNNING') ORDER BY created_at, id") as { data: string }[];

  let recovered = 0;

  const finishedAt =
    new Date(now).toISOString();

  for (const row of rows) {
    const job =
      JSON.parse(row.data) as ExecutionJob;

    await resumeLogs(job.id);

    if (job.runner || job.github) {
      liveJobs.set(job.id, withDerivedStatus(job));
      continue;
    }

    recovered += 1;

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

    await saveExecutionJob(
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

  return recovered;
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

function countsOf(
  result: ExecutionJob["result"],
): ExecutionSummary["result"] {
  if (!result) {
    return undefined;
  }

  const { tests: _tests, failures: _failures, ...counts } = result;
  return counts;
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
    result: countsOf(job.result),
    error: job.error,
    artifactCount: job.artifacts.length,
  };
}

/**
 * Execution history, newest first. Keyset pagination on (created_at, id)
 * keeps pages stable while new executions are created. Throws
 * InvalidCursorError for a cursor this function did not produce.
 */
export async function listExecutions(
  workspace: WorkspaceId,
  filters: ExecutionListFilters,
  limit: number,
  cursor?: string | undefined,
): Promise<ExecutionListPage> {

  const conditions = ["workspace_id = ?"];
  const parameters: string[] = [workspace];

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
    conditions.push("environment = ?");
    parameters.push(filters.environment);
  }

  if (cursor) {
    const after =
      decodeCursor(cursor);

    conditions.push("(created_at < ? OR (created_at = ? AND id < ?))");
    parameters.push(after.createdAt, after.createdAt, after.id);
  }

  const rows =
    await all(`SELECT id, created_at, summary, CASE WHEN summary IS NULL THEN data END AS data FROM executions
         WHERE ${conditions.join(" AND ")}
         ORDER BY created_at DESC, id DESC
         LIMIT ?`, ...parameters, limit + 1) as { id: string; created_at: string; summary: string | null; data: string | null }[];

  const page =
    rows.slice(0, limit);

  const items =
    page.map(
      (row) => {
        // Running executions are served from memory, like getExecutionJob.
        const job = liveJobs.get(row.id) ?? withDerivedStatus(JSON.parse(row.summary ?? row.data ?? "") as ExecutionJob);
        return toSummary(job, row.created_at);
      },
    );

  for (const row of page) {
    if (row.data !== null) await run("UPDATE executions SET summary = ? WHERE id = ? AND summary IS NULL AND data = ?", withoutTests(withDerivedStatus(JSON.parse(row.data) as ExecutionJob)), row.id, row.data);
  }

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
      liveJobs.get(row.id) ??
        withDerivedStatus(JSON.parse(row.data) as ExecutionJob),
    createdAt: row.created_at,
  };
}

/** Executions created at or after `sinceIso`, newest first. */
export async function listExecutionsCreatedSince(
  workspace: WorkspaceId,
  sinceIso: string,
): Promise<StoredExecution[]> {

  const rows =
    await all(`SELECT id, created_at, data FROM executions
         WHERE workspace_id = ? AND created_at >= ?
         ORDER BY created_at DESC, id DESC`, workspace, sinceIso) as { id: string; created_at: string; data: string }[];

  return rows.map(toStoredExecution);
}

/** Executions of one project (or of all the ones of the space) created at or after `sinceIso`, newest first. */
export async function listProjectExecutionsSince(
  workspace: WorkspaceId,
  projectId: string | undefined,
  sinceIso: string,
): Promise<StoredExecution[]> {
  if (!projectId) return listExecutionsCreatedSince(workspace, sinceIso);
  const rows =
    await all(`SELECT id, created_at, data FROM executions
         WHERE workspace_id = ? AND project_id = ? AND created_at >= ?
         ORDER BY created_at DESC, id DESC`, workspace, projectId, sinceIso) as { id: string; created_at: string; data: string }[];
  return rows.map(toStoredExecution);
}

/** The most recent execution of each project, whenever it happened. */
export async function listLatestExecutionPerProject(
  workspace: WorkspaceId,
): Promise<StoredExecution[]> {

  const rows =
    await all(`SELECT e.id, e.created_at, e.data FROM executions e
         WHERE e.workspace_id = ? AND e.id = (
           SELECT i.id FROM executions i
           WHERE i.project_id = e.project_id
           ORDER BY i.created_at DESC, i.id DESC
           LIMIT 1
         )`, workspace) as { id: string; created_at: string; data: string }[];

  return rows.map(toStoredExecution);
}

/** Executions QUEUED or RUNNING of a space. */
export async function listActiveExecutionJobs(
  workspace: WorkspaceId,
): Promise<ExecutionJob[]> {
  const jobs =
    listActiveExecutionJobsOfAnySpace();

  const owners =
    new Map(await Promise.all([...new Set(jobs.map((job) => job.projectId))].map(async (id) => [id, await workspaceOfProject(id)] as const)));

  return jobs.filter((job) => owners.get(job.projectId) === workspace);
}

/** For whoever runs them: every QUEUED or RUNNING execution of this backend process. */
export function listActiveExecutionJobsOfAnySpace(): ExecutionJob[] {
  return [...liveJobs.values()].filter((job) => isActiveStatus(job.status));
}

/** The execution a CI publication already created, by its external id. */
export async function findExecutionByExternalId(
  projectId: string,
  externalId: string,
): Promise<ExecutionJob | undefined> {
  const row = await one("SELECT data FROM executions WHERE project_id = ? AND external_id = ?", projectId, externalId) as { data: string } | undefined;

  return row ? withDerivedStatus(JSON.parse(row.data) as ExecutionJob) : undefined;
}

/** Distinct branches and environments seen in the history (for filters). */
export async function listExecutionFacets(
  workspace: WorkspaceId,
  projectId?: string | undefined,
): Promise<{ branches: string[]; environments: string[] }> {
  const where = projectId ? "WHERE workspace_id = ? AND project_id = ?" : "WHERE workspace_id = ?";
  const parameters = projectId ? [workspace, projectId] : [workspace];

  const branches = await all(`SELECT DISTINCT branch AS value FROM executions ${where} AND branch IS NOT NULL ORDER BY branch`, ...parameters) as { value: string }[];
  const environments = await all(`SELECT DISTINCT environment AS value FROM executions ${where} AND environment IS NOT NULL ORDER BY environment`, ...parameters) as { value: string }[];

  return {
    branches: branches.map((row) => row.value),
    environments: environments.map((row) => row.value),
  };
}

/** Test helper: forget in-memory state, as a backend restart would. */
export function resetExecutionMemory(): void {
  liveJobs.clear();
  writes.clear();
  plans.clear();
}
