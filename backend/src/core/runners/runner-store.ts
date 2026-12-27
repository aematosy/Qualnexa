import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import { all, one, run } from "../../infrastructure/persistence/database.js";
import type { WorkspaceId } from "../workspaces/workspace.js";
import type { PairingRequest } from "./pairing.js";
import type { DeviceDescription } from "./protocol.js";

/** A computer that runs tests for a published Qualnexa. */
export interface Runner {
  id: string;
  /** Of whoever allowed it: it only runs what is of that space. */
  workspace: WorkspaceId;
  name: string;
  /** `process.platform` of the computer. */
  platform: string;
  /** Without it only administrators run tests there. */
  membersCanRun: boolean;
  createdAt: string;
  createdBy: string;
  /** The ones below, only of a computer with the Agent. */
  deviceId?: string | undefined;
  arch?: string | undefined;
  agentVersion?: string | undefined;
  engineVersion?: string | undefined;
  lastSeenAt?: string | undefined;
  revokedAt?: string | undefined;
}

interface Row {
  id: string;
  workspace_id: WorkspaceId;
  name: string;
  platform: string;
  prefix: string;
  hash: string;
  members_can_run: number;
  created_at: string;
  created_by: string;
  revoked_at: string | null;
  device_id: string | null;
  arch: string | null;
  agent_version: string | null;
  engine_version: string | null;
  last_seen_at: string | null;
}

const TOKEN = /^qnr_([0-9a-f]{12})_[0-9a-f]{64}$/;

const toRunner = (row: Row): Runner => ({
  id: row.id, workspace: row.workspace_id, name: row.name, platform: row.platform, membersCanRun: row.members_can_run === 1, createdAt: row.created_at, createdBy: row.created_by,
  deviceId: row.device_id ?? undefined, arch: row.arch ?? undefined, agentVersion: row.agent_version ?? undefined, engineVersion: row.engine_version ?? undefined,
  lastSeenAt: row.last_seen_at ?? undefined, revokedAt: row.revoked_at ?? undefined,
});

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

function newToken(): { token: string; prefix: string; hash: string } {
  const prefix = randomBytes(6).toString("hex");
  const token = `qnr_${prefix}_${randomBytes(32).toString("hex")}`;
  return { token, prefix, hash: hashOf(token) };
}

async function rowOf(token: string): Promise<Row | undefined> {
  const prefix = TOKEN.exec(token)?.[1];
  const row = prefix ? await one<Row>("SELECT * FROM runners WHERE prefix = ?", prefix) : undefined;
  return row && timingSafeEqual(Buffer.from(row.hash, "hex"), Buffer.from(hashOf(token), "hex")) ? row : undefined;
}

export async function findRunnerByToken(token: string): Promise<Runner | undefined> {
  const row = await rowOf(token);
  return row && !row.revoked_at ? toRunner(row) : undefined;
}

/**
 * Registers a computer and returns its token, the only time it is visible.
 * One that was already connected to the same space proves it with its earlier
 * token and keeps its projects and history.
 */
export async function registerRunner(
  workspace: WorkspaceId,
  input: { name: string; platform: string; createdBy: string; earlierToken?: string | undefined },
  now = new Date(),
): Promise<{ runner: Runner; token: string }> {
  const { token, prefix, hash } = newToken();
  const earlier = input.earlierToken ? await rowOf(input.earlierToken) : undefined;

  if (earlier?.workspace_id === workspace) {
    await run("UPDATE runners SET name = ?, platform = ?, prefix = ?, hash = ?, revoked_at = NULL WHERE id = ?", input.name, input.platform, prefix, hash, earlier.id);
    return { runner: toRunner({ ...earlier, name: input.name, platform: input.platform }), token };
  }

  const runner: Runner = { id: randomUUID(), workspace, name: input.name, platform: input.platform, membersCanRun: false, createdAt: now.toISOString(), createdBy: input.createdBy };
  await run(
    "INSERT INTO runners (id, name, platform, prefix, hash, members_can_run, created_at, created_by, workspace_id) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)",
    runner.id, runner.name, runner.platform, prefix, hash, runner.createdAt, runner.createdBy, workspace,
  );
  return { runner, token };
}

/** Where the computer of an Agent is connected now, if it is. */
export async function connectedDevice(deviceId: string): Promise<Runner | undefined> {
  const row = await one<Row>("SELECT * FROM runners WHERE device_id = ? AND revoked_at IS NULL", deviceId);
  return row && toRunner(row);
}

/**
 * The computer of an Agent that someone allowed. It is the same one as before
 * when the space already knew it, with its new token instead of the earlier one.
 */
export async function registerDevice(workspace: WorkspaceId, device: PairingRequest, allowedBy: string, now = new Date()): Promise<Runner> {
  const row = await one<Row>(
    `INSERT INTO runners (id, name, platform, prefix, hash, members_can_run, created_at, created_by, device_id, arch, agent_version, engine_version, workspace_id)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id, device_id) DO UPDATE SET name = excluded.name, platform = excluded.platform, prefix = excluded.prefix, hash = excluded.hash,
       members_can_run = CASE WHEN runners.revoked_at IS NULL THEN runners.members_can_run ELSE 0 END, created_by = excluded.created_by,
       arch = excluded.arch, agent_version = excluded.agent_version, engine_version = excluded.engine_version, revoked_at = NULL
     RETURNING *`,
    randomUUID(), device.name, device.platform, device.prefix, device.hash, now.toISOString(), allowedBy, device.deviceId, device.arch, device.agentVersion, device.engineVersion ?? null, workspace,
  );
  if (!row) throw new Error("The computer could not be saved.");
  return toRunner(row);
}

export async function updateDevice(id: string, device: DeviceDescription): Promise<void> {
  await run("UPDATE runners SET name = ?, platform = ?, arch = ?, agent_version = ?, engine_version = COALESCE(?, engine_version) WHERE id = ?",
    device.name, device.platform, device.arch, device.agentVersion, device.engineVersion ?? null, id);
}

export async function saveLastSeen(id: string, at: number): Promise<void> {
  await run("UPDATE runners SET last_seen_at = ? WHERE id = ?", new Date(at).toISOString(), id);
}

/** The ones that were disconnected are only told when they have the Agent: it keeps its identity. */
export async function listRunners(workspace: WorkspaceId, withRevoked = false): Promise<Runner[]> {
  return (await all<Row>(`SELECT * FROM runners WHERE workspace_id = ? AND (revoked_at IS NULL ${withRevoked ? "OR device_id IS NOT NULL" : ""}) ORDER BY created_at, id`, workspace)).map(toRunner);
}

/** One that is connected to that space. */
export async function getRunner(workspace: WorkspaceId, id: string): Promise<Runner | undefined> {
  const row = await one<Row>("SELECT * FROM runners WHERE id = ? AND workspace_id = ? AND revoked_at IS NULL", id, workspace);
  return row && toRunner(row);
}

/** The one that has a project: its location already says which, so nobody chose it. */
export async function getRunnerOfAnySpace(id: string): Promise<Runner | undefined> {
  const row = await one<Row>("SELECT * FROM runners WHERE id = ? AND revoked_at IS NULL", id);
  return row && toRunner(row);
}

export async function allowMembers(workspace: WorkspaceId, id: string, allowed: boolean): Promise<Runner | undefined> {
  await run("UPDATE runners SET members_can_run = ? WHERE id = ? AND workspace_id = ?", allowed ? 1 : 0, id, workspace);
  return getRunner(workspace, id);
}

export async function revokeRunner(id: string, now = new Date()): Promise<boolean> {
  return await run("UPDATE runners SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", now.toISOString(), id) > 0;
}
