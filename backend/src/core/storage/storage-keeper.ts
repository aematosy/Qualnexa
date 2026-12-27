import { forgetOldSecurityEvents } from "../accounts/security-events.js";
import { rm } from "node:fs/promises";

import { reportsDirectoryFor } from "../../config/reports-dir.js";
import { all, run, transaction } from "../../infrastructure/persistence/database.js";
import { StorageUnavailableError } from "../../infrastructure/storage/file-store.js";
import { archiveLog, expireLog } from "../execution/execution-log-archive.js";
import { getExecutionJobOfAnySpace, getLiveExecutionJob, isActiveStatus } from "../execution/execution-store.js";
import type { ExecutionJob } from "../execution/model.js";
import { installationEnv } from "../settings/settings-store.js";
import { keepDaysOfLimitedSpaces } from "../workspaces/limits.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";
import { executionsWithLocalArtifacts, hasRemoteStore, removeArtifacts, uploadArtifacts, uploadLocalLogs } from "./execution-files.js";

export const SWEEP_INTERVAL_MS = 10 * 60_000;

const DAY_MS = 86_400_000;
const BATCH = 100;

export interface StorageProblem {
  at: string;
  reason: string;
}

let problem: StorageProblem | undefined;

/** The last failure, until everything pending is stored. */
export function storageProblem(): StorageProblem | undefined {
  return problem;
}

function reasonOf(error: unknown): string {
  return error instanceof StorageUnavailableError
    ? error.reason
    : (error as { code?: unknown } | undefined)?.code as string | undefined ?? "unexpected error";
}

function note(error: unknown, now = new Date()): void {
  problem = { at: now.toISOString(), reason: reasonOf(error) };
}

/**
 * Stores the files of an execution that has just finished. Never fails: what
 * could not be stored stays on this machine, readable, until a later sweep.
 */
export async function storeExecutionFiles(job: ExecutionJob): Promise<void> {
  try {
    await uploadArtifacts(job);
  } catch (error) {
    note(error);
  }
}

/** Files and log of an execution that has just finished. */
export async function storeFinishedExecution(job: ExecutionJob): Promise<void> {
  await storeExecutionFiles(job);
  try {
    await archiveLog(job.id);
  } catch (error) {
    note(error);
  }
}

/** Days to keep something; undefined (also for an invalid value) keeps it forever. */
export function retentionDays(value: string | undefined): number | undefined {
  const days = /^\d+$/.test(value?.trim() ?? "") ? Number(value) : 0;
  return days >= 1 ? days : undefined;
}

/** `everyone` or only the spaces that have limits. */
type Whose = "everyone" | "limited";

async function expired(column: string, days: number, now: Date, whose: Whose): Promise<string[]> {
  // A result published late counts from its publication.
  return (await all<{ id: string }>(
    `SELECT id FROM executions
     WHERE status NOT IN ('QUEUED', 'RUNNING') AND ${column} AND GREATEST(created_at, finished_at) < ? AND (? = 'everyone' OR workspace_id <> ?)
     ORDER BY created_at LIMIT ${BATCH}`,
    new Date(now.getTime() - days * DAY_MS).toISOString(), whose, INITIAL_WORKSPACE,
  )).map((row) => row.id);
}

/** Deletes the files of an execution; its result and metrics stay. */
async function expireFiles(executionId: string, now: Date): Promise<void> {
  await removeArtifacts(executionId);
  await rm(reportsDirectoryFor(executionId), { recursive: true, force: true });

  await transaction(async () => {
    const [row] = await all<{ data: string }>("SELECT data FROM executions WHERE id = ? FOR UPDATE", executionId);
    if (!row) return;
    const job = JSON.parse(row.data) as ExecutionJob;
    const data = job.artifacts.length > 0 ? { ...job, artifacts: [], filesExpiredAt: now.toISOString() } : job;
    await run("UPDATE executions SET data = ?, summary = NULL, files_bytes = 0, files_expired_at = ? WHERE id = ?", JSON.stringify(data), now.toISOString(), executionId);
  });
}

async function applyRetention(now: Date): Promise<void> {
  const env = await installationEnv();
  await expire(retentionDays(env.QUALNEXA_FILES_RETENTION_DAYS), retentionDays(env.QUALNEXA_LOGS_RETENTION_DAYS), now, "everyone");
  const days = await keepDaysOfLimitedSpaces();
  await expire(days, days, now, "limited");
  await forgetOldSecurityEvents(now);
}

async function expire(files: number | undefined, logs: number | undefined, now: Date, whose: Whose): Promise<void> {
  if (files) {
    for (let ids = await expired("files_expired_at IS NULL", files, now, whose); ids.length > 0; ids = await expired("files_expired_at IS NULL", files, now, whose)) {
      for (const id of ids) await expireFiles(id, now);
    }
  }
  if (logs) {
    const column = "log_location IS DISTINCT FROM 'EXPIRED'";
    for (let ids = await expired(column, logs, now, whose); ids.length > 0; ids = await expired(column, logs, now, whose)) {
      for (const id of ids) await expireLog(id);
    }
  }
}

async function uploadPending(): Promise<void> {
  if (!hasRemoteStore()) return;
  for (const id of await executionsWithLocalArtifacts()) {
    const job = await getExecutionJobOfAnySpace(id);
    // Folders of runs in progress, or that are not ours, are left alone.
    if (job && !isActiveStatus(job.status) && !getLiveExecutionJob(id)) await uploadArtifacts(job);
  }
  await uploadLocalLogs();
}

async function archivePending(): Promise<void> {
  for (;;) {
    const rows = await all<{ id: string }>(
      `SELECT e.id FROM executions e
       WHERE e.status NOT IN ('QUEUED', 'RUNNING') AND e.log_location IS NULL
         AND EXISTS (SELECT 1 FROM execution_logs l WHERE l.execution_id = e.id)
       ORDER BY e.created_at LIMIT ${BATCH}`,
    );
    // The last lines of an execution still in memory may not be written yet.
    const ready = rows.filter((row) => !getLiveExecutionJob(row.id));
    if (ready.length === 0) return;
    for (const row of ready) await archiveLog(row.id);
  }
}

let sweeping: Promise<StorageProblem | undefined> | undefined;

/**
 * Deletes what is past its retention, then stores what an earlier failure,
 * stop or version left behind. Returns the problem that stopped it, if any.
 */
export function sweepStorage(now: Date = new Date()): Promise<StorageProblem | undefined> {
  sweeping ??= (async () => {
    let failure: unknown;
    for (const step of [() => applyRetention(now), uploadPending, archivePending]) {
      try {
        await step();
      } catch (error) {
        failure ??= error;
      }
    }

    if (failure) note(failure);
    else problem = undefined;
    return problem;
  })().finally(() => {
    sweeping = undefined;
  });

  return sweeping;
}
