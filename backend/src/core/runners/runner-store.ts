import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import { all, one, run } from "../../infrastructure/persistence/database.js";

/** A computer that runs tests for a published Qualnexa. */
export interface Runner {
  id: string;
  name: string;
  /** `process.platform` of the computer. */
  platform: string;
  /** Without it only administrators run tests there. */
  membersCanRun: boolean;
  createdAt: string;
  createdBy: string;
}

interface Row {
  id: string;
  name: string;
  platform: string;
  prefix: string;
  hash: string;
  members_can_run: number;
  created_at: string;
  created_by: string;
  revoked_at: string | null;
}

const TOKEN = /^qnr_([0-9a-f]{12})_[0-9a-f]{64}$/;

const toRunner = (row: Row): Runner => ({
  id: row.id, name: row.name, platform: row.platform, membersCanRun: row.members_can_run === 1, createdAt: row.created_at, createdBy: row.created_by,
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
 * One that was already connected proves it with its earlier token and keeps
 * its projects and history.
 */
export async function registerRunner(
  input: { name: string; platform: string; createdBy: string; earlierToken?: string | undefined },
  now = new Date(),
): Promise<{ runner: Runner; token: string }> {
  const { token, prefix, hash } = newToken();
  const earlier = input.earlierToken ? await rowOf(input.earlierToken) : undefined;

  if (earlier) {
    await run("UPDATE runners SET name = ?, platform = ?, prefix = ?, hash = ?, revoked_at = NULL WHERE id = ?", input.name, input.platform, prefix, hash, earlier.id);
    return { runner: toRunner({ ...earlier, name: input.name, platform: input.platform }), token };
  }

  const runner: Runner = { id: randomUUID(), name: input.name, platform: input.platform, membersCanRun: false, createdAt: now.toISOString(), createdBy: input.createdBy };
  await run(
    "INSERT INTO runners (id, name, platform, prefix, hash, members_can_run, created_at, created_by) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
    runner.id, runner.name, runner.platform, prefix, hash, runner.createdAt, runner.createdBy,
  );
  return { runner, token };
}

export async function listRunners(): Promise<Runner[]> {
  return (await all<Row>("SELECT * FROM runners WHERE revoked_at IS NULL ORDER BY created_at, id")).map(toRunner);
}

export async function getRunner(id: string): Promise<Runner | undefined> {
  const row = await one<Row>("SELECT * FROM runners WHERE id = ? AND revoked_at IS NULL", id);
  return row && toRunner(row);
}

export async function allowMembers(id: string, allowed: boolean): Promise<Runner | undefined> {
  await run("UPDATE runners SET members_can_run = ? WHERE id = ?", allowed ? 1 : 0, id);
  return getRunner(id);
}

export async function revokeRunner(id: string, now = new Date()): Promise<boolean> {
  return await run("UPDATE runners SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", now.toISOString(), id) > 0;
}
