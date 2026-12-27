import { all, one, run } from "../../infrastructure/persistence/database.js";
import type { ExecutionArtifact, ExecutionJob } from "../execution/model.js";
import { installationEnv } from "../settings/settings-store.js";
import { INITIAL_WORKSPACE, type WorkspaceId } from "./workspace.js";

const MB = 1024 * 1024;

/** What a space may use. The initial one, of whoever pays for the server, has no limits. */
export interface SpaceLimits {
  projects: number;
  computers: number;
  runsPerMonth: number;
  runsAtOnce: number;
  storageBytes: number;
  /** Days that its files and logs are kept. */
  keepDays: number;
  /** Characters of the output of one run. */
  logSize: number;
}

export interface SpaceUsage {
  projects: number;
  computers: number;
  /** Of this month, in UTC. */
  runs: number;
  runsNow: number;
  storageBytes: number;
}

/** Setting → what applies while the owner does not choose. */
export const LIMIT_DEFAULTS = {
  QUALNEXA_LIMIT_PROJECTS: 5,
  QUALNEXA_LIMIT_COMPUTERS: 2,
  QUALNEXA_LIMIT_RUNS_MONTH: 200,
  QUALNEXA_LIMIT_RUNS_AT_ONCE: 1,
  QUALNEXA_LIMIT_STORAGE_MB: 500,
  QUALNEXA_LIMIT_KEEP_DAYS: 14,
  QUALNEXA_LIMIT_LOG_MB: 10,
} as const;

export class LimitReachedError extends Error {
  /** Fastify answers with both when nobody catches it. */
  readonly statusCode = 409;
  readonly code = "limit_reached";
}

async function configured(): Promise<SpaceLimits> {
  const env = await installationEnv();
  const value = (key: keyof typeof LIMIT_DEFAULTS) => {
    const given = Number(env[key]);
    return Number.isInteger(given) && given >= 1 ? given : LIMIT_DEFAULTS[key];
  };
  return {
    projects: value("QUALNEXA_LIMIT_PROJECTS"),
    computers: value("QUALNEXA_LIMIT_COMPUTERS"),
    runsPerMonth: value("QUALNEXA_LIMIT_RUNS_MONTH"),
    runsAtOnce: value("QUALNEXA_LIMIT_RUNS_AT_ONCE"),
    storageBytes: value("QUALNEXA_LIMIT_STORAGE_MB") * MB,
    keepDays: value("QUALNEXA_LIMIT_KEEP_DAYS"),
    logSize: value("QUALNEXA_LIMIT_LOG_MB") * MB,
  };
}

/** Undefined: without limits. */
export async function limitsOf(workspace: WorkspaceId): Promise<SpaceLimits | undefined> {
  return workspace === INITIAL_WORKSPACE ? undefined : configured();
}

/** Days that every space with limits keeps its files. */
export async function keepDaysOfLimitedSpaces(): Promise<number> {
  return (await configured()).keepDays;
}

export const filesSize = (artifacts: readonly ExecutionArtifact[]): number =>
  artifacts.reduce((sum, artifact) => sum + (artifact.sizeBytes || 0), 0);

const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

async function count(sql: string, ...values: string[]): Promise<number> {
  return (await one<{ total: number }>(sql, ...values))?.total ?? 0;
}

/** The ones that a computer no longer shares keep their history and do not count. */
const projectsOf = (workspace: WorkspaceId) =>
  all<{ manifest: string }>("SELECT manifest FROM projects WHERE workspace_id = ?", workspace)
    .then((rows) => rows.filter((row) => (JSON.parse(row.manifest) as { available?: boolean }).available !== false).length);
const computersOf = (workspace: WorkspaceId, exceptDevice = "") =>
  count("SELECT COUNT(*)::int AS total FROM runners WHERE workspace_id = ? AND revoked_at IS NULL AND COALESCE(device_id, '') <> ?", workspace, exceptDevice || "-");
const runsOf = (workspace: WorkspaceId, now: Date) =>
  count("SELECT COUNT(*)::int AS total FROM executions WHERE workspace_id = ? AND created_at >= ?", workspace, monthStart(now));
const runsNowOf = (workspace: WorkspaceId) =>
  count("SELECT COUNT(*)::int AS total FROM executions WHERE workspace_id = ? AND status IN ('QUEUED', 'RUNNING')", workspace);

async function storageOf(workspace: WorkspaceId): Promise<number> {
  // Runs of earlier versions get their size the first time that it is asked.
  for (;;) {
    const rows = await all<{ id: string; data: string }>("SELECT id, data FROM executions WHERE workspace_id = ? AND files_bytes IS NULL LIMIT 100", workspace);
    if (rows.length === 0) break;
    for (const row of rows) await run("UPDATE executions SET files_bytes = ? WHERE id = ? AND files_bytes IS NULL", filesSize((JSON.parse(row.data) as ExecutionJob).artifacts ?? []), row.id);
  }
  return (await one<{ total: number }>("SELECT COALESCE(SUM(files_bytes), 0)::float8 AS total FROM executions WHERE workspace_id = ?", workspace))?.total ?? 0;
}

export async function usageOf(workspace: WorkspaceId, now = new Date()): Promise<SpaceUsage> {
  return {
    projects: await projectsOf(workspace),
    computers: await computersOf(workspace),
    runs: await runsOf(workspace, now),
    runsNow: await runsNowOf(workspace),
    storageBytes: await storageOf(workspace),
  };
}

const plural = (amount: number, one: string, many = `${one}s`) => `${amount} ${amount === 1 ? one : many}`;

/** Fails when the space cannot have one project more. */
export async function requireRoomForProject(workspace: WorkspaceId): Promise<void> {
  const limits = await limitsOf(workspace);
  if (limits && await projectsOf(workspace) >= limits.projects) {
    throw new LimitReachedError(`Your space can have ${plural(limits.projects, "project")}. Stop sharing one from its computer to add another.`);
  }
}

/** `deviceId`: the one that asks, that may be connected already. */
export async function requireRoomForComputer(workspace: WorkspaceId, deviceId?: string): Promise<void> {
  const limits = await limitsOf(workspace);
  if (limits && await computersOf(workspace, deviceId) >= limits.computers) {
    throw new LimitReachedError(`Your space can have ${plural(limits.computers, "computer")}. Disconnect one in Settings → Computers to connect another.`);
  }
}

/** `atOnce`: also how many can be waiting or running. What a pipeline publishes has already run. */
export async function requireRoomForRun(workspace: WorkspaceId, { atOnce }: { atOnce: boolean }, now = new Date()): Promise<void> {
  const limits = await limitsOf(workspace);
  if (!limits) return;
  if (atOnce && await runsNowOf(workspace) >= limits.runsAtOnce) {
    throw new LimitReachedError(`Your space runs ${plural(limits.runsAtOnce, "execution")} at a time. Wait until it finishes, or stop it.`);
  }
  if (await runsOf(workspace, now) >= limits.runsPerMonth) {
    throw new LimitReachedError(`Your space has used its ${plural(limits.runsPerMonth, "run")} of this month. It starts again on day 1.`);
  }
}

/** Which files of a run fit in what is left of the space, in their order. Its results are always kept. */
export async function filesThatFit(workspace: WorkspaceId, artifacts: ExecutionArtifact[]): Promise<{ kept: ExecutionArtifact[]; left: ExecutionArtifact[] }> {
  const limits = await limitsOf(workspace);
  if (!limits || artifacts.length === 0) return { kept: artifacts, left: [] };
  let free = limits.storageBytes - await storageOf(workspace);
  const kept: ExecutionArtifact[] = [];
  const left: ExecutionArtifact[] = [];
  for (const artifact of artifacts) {
    if (artifact.sizeBytes <= free) {
      kept.push(artifact);
      free -= artifact.sizeBytes;
    } else left.push(artifact);
  }
  return { kept, left };
}

const turns = new Map<string, Promise<unknown>>();

/** One after another in each space, so that two at once do not take the same last place. */
export function inTurn<T>(workspace: WorkspaceId, work: () => Promise<T>): Promise<T> {
  if (workspace === INITIAL_WORKSPACE) return work();
  const mine = (turns.get(workspace) ?? Promise.resolve()).catch(() => undefined).then(work);
  turns.set(workspace, mine);
  const done = () => { if (turns.get(workspace) === mine) turns.delete(workspace); };
  mine.then(done, done);
  return mine;
}
