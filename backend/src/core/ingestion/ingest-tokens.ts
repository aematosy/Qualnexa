import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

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
export function createIngestToken(projectId: string, name: string, now = Date.now()): { token: string; info: IngestTokenInfo } {
  const prefix = base62(8);
  const token = `qnx_${prefix}_${base62(32)}`;
  const row: TokenRow = {
    id: randomUUID(), project_id: projectId, name: name.trim(), prefix,
    hash: hashOf(token).toString("hex"), created_at: new Date(now).toISOString(), last_used_at: null, revoked_at: null,
  };

  getDatabase()
    .prepare("INSERT INTO ingest_tokens (id, project_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(row.id, row.project_id, row.name, row.prefix, row.hash, row.created_at);

  return { token, info: toInfo(row) };
}

export function listIngestTokens(projectId?: string): IngestTokenInfo[] {
  const rows = projectId
    ? getDatabase().prepare("SELECT * FROM ingest_tokens WHERE project_id = ? ORDER BY created_at DESC").all(projectId)
    : getDatabase().prepare("SELECT * FROM ingest_tokens ORDER BY created_at DESC").all();
  return (rows as unknown as TokenRow[]).map(toInfo);
}

export function revokeIngestToken(id: string, now = Date.now()): IngestTokenInfo | undefined {
  getDatabase().prepare("UPDATE ingest_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?").run(new Date(now).toISOString(), id);
  const row = getDatabase().prepare("SELECT * FROM ingest_tokens WHERE id = ?").get(id) as TokenRow | undefined;
  return row ? toInfo(row) : undefined;
}

/**
 * The active token matching `value`, or undefined. Looks the token up by
 * its prefix and compares hashes in constant time; records its last use.
 */
export function verifyIngestToken(value: string, now = Date.now()): IngestTokenInfo | undefined {
  const match = /^qnx_([0-9A-Za-z]{8})_[0-9A-Za-z]{32}$/.exec(value.trim());

  if (!match) {
    return undefined;
  }

  const row = getDatabase().prepare("SELECT * FROM ingest_tokens WHERE prefix = ?").get(match[1] as string) as TokenRow | undefined;

  if (!row || row.revoked_at) {
    return undefined;
  }

  const expected = Buffer.from(row.hash, "hex");
  const actual = hashOf(value.trim());

  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return undefined;
  }

  const usedAt = new Date(now).toISOString();
  getDatabase().prepare("UPDATE ingest_tokens SET last_used_at = ? WHERE id = ?").run(usedAt, row.id);
  return toInfo({ ...row, last_used_at: usedAt });
}
