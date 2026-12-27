import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import {
  all,
  one,
  run,
} from "../../infrastructure/persistence/database.js";

import type {
  WorkspaceId,
} from "../workspaces/workspace.js";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** What can be shown about a token after it was created (never its value). */
export interface IngestTokenInfo {
  id: string;
  projectId: string;
  name: string;
  /** `qnx_<prefix>`: enough to recognise the token, useless to use it. */
  hint: string;
  createdAt: string;
  lastUsedAt?: string | undefined;
  revokedAt?: string | undefined;
}

const OF_SPACE = "project_id IN (SELECT id FROM projects WHERE workspace_id = ?)";

interface TokenRow {
  id: string;
  project_id: string;
  name: string;
  prefix: string;
  hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

function base62(length: number): string {
  // Rejection sampling keeps every character equally likely.
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < 248 && out.length < length) out += ALPHABET[byte % 62];
    }
  }
  return out;
}

function hashOf(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

function toInfo(row: TokenRow): IngestTokenInfo {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    hint: `qnx_${row.prefix}…`,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? undefined,
    revokedAt: row.revoked_at ?? undefined,
  };
}

/** Creates a token for a project. The returned value is the only time it is visible. */
export async function createIngestToken(projectId: string, name: string, now = Date.now()): Promise<{ token: string; info: IngestTokenInfo }> {
  const prefix = base62(8);
  const token = `qnx_${prefix}_${base62(32)}`;
  const row: TokenRow = {
    id: randomUUID(), project_id: projectId, name: name.trim(), prefix,
    hash: hashOf(token).toString("hex"), created_at: new Date(now).toISOString(), last_used_at: null, revoked_at: null,
  };

  await run("INSERT INTO ingest_tokens (id, project_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)", row.id, row.project_id, row.name, row.prefix, row.hash, row.created_at);

  return { token, info: toInfo(row) };
}

/** Of the projects of a space, or of one of them. */
export async function listIngestTokens(workspace: WorkspaceId, projectId?: string): Promise<IngestTokenInfo[]> {
  const rows = projectId
    ? await all(`SELECT * FROM ingest_tokens WHERE ${OF_SPACE} AND project_id = ? ORDER BY created_at DESC`, workspace, projectId)
    : await all(`SELECT * FROM ingest_tokens WHERE ${OF_SPACE} ORDER BY created_at DESC`, workspace);
  return (rows as unknown as TokenRow[]).map(toInfo);
}

export async function revokeIngestToken(workspace: WorkspaceId, id: string, now = Date.now()): Promise<IngestTokenInfo | undefined> {
  await run(`UPDATE ingest_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE ${OF_SPACE} AND id = ?`, new Date(now).toISOString(), workspace, id);
  const row = await one(`SELECT * FROM ingest_tokens WHERE ${OF_SPACE} AND id = ?`, workspace, id) as TokenRow | undefined;
  return row ? toInfo(row) : undefined;
}

/**
 * The active token matching `value`, or undefined. Looks the token up by
 * its prefix and compares hashes in constant time; records its last use.
 */
export async function verifyIngestToken(value: string, now = Date.now()): Promise<IngestTokenInfo | undefined> {
  const match = /^qnx_([0-9A-Za-z]{8})_[0-9A-Za-z]{32}$/.exec(value.trim());

  if (!match) {
    return undefined;
  }

  const row = await one("SELECT * FROM ingest_tokens WHERE prefix = ?", match[1] as string) as TokenRow | undefined;

  if (!row || row.revoked_at) {
    return undefined;
  }

  const expected = Buffer.from(row.hash, "hex");
  const actual = hashOf(value.trim());

  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return undefined;
  }

  const usedAt = new Date(now).toISOString();
  await run("UPDATE ingest_tokens SET last_used_at = ? WHERE id = ?", usedAt, row.id);
  return toInfo({ ...row, last_used_at: usedAt });
}
