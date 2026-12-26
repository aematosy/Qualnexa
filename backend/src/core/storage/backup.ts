import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

import { dataDirectory } from "../../config/data-dir.js";
import { all, closeDatabase, migrate, one, openDatabase, run, schemaVersion, transaction, type DatabaseTarget, type SqlValue } from "../../infrastructure/persistence/database.js";
import { MIGRATIONS } from "../../infrastructure/persistence/schema.js";
import { StorageUnavailableError } from "../../infrastructure/storage/file-store.js";
import { listFiles, removeFile, storeFile } from "./execution-files.js";

const PREFIX = "backups/";
const KEEP = 7;
const PAGE = 200;
/** Whoever restores signs in again: open sessions and one-use links are not worth copying. */
const LEFT_OUT = ["sessions", "auth_tokens", "schema_migrations"];

interface Header {
  qualnexaBackup: 1;
  schema: number;
  createdAt: string;
}

async function tables(): Promise<string[]> {
  return (await all<{ name: string }>(
    "SELECT table_name::text AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY 1",
  )).map((row) => row.name).filter((name) => !LEFT_OUT.includes(name));
}

/** Every line of a backup: a header, one `[table, row]` per row and an end that proves it is whole. */
async function* lines(now: Date): AsyncGenerator<string> {
  const header: Header = { qualnexaBackup: 1, schema: await schemaVersion(), createdAt: now.toISOString() };
  yield `${JSON.stringify(header)}\n`;

  let rows = 0;
  for (const table of await tables()) {
    // Generated positions are not copied; keeping their order is enough.
    const generated = (await all<{ name: string }>(
      "SELECT column_name::text AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND is_identity = 'YES'", table,
    )).map((column) => column.name);

    await run(`DECLARE backup_rows NO SCROLL CURSOR FOR SELECT * FROM ${table}${generated[0] ? ` ORDER BY ${generated[0]}` : ""}`);
    for (;;) {
      const page = await all<Record<string, unknown>>(`FETCH ${PAGE} FROM backup_rows`);
      if (page.length === 0) break;
      for (const row of page) {
        for (const name of generated) delete row[name];
        rows += 1;
        yield `${JSON.stringify([table, row])}\n`;
      }
    }
    await run("CLOSE backup_rows");
  }
  yield `${JSON.stringify({ end: true, rows })}\n`;
}

/** Writes a consistent copy of the database, whatever happens meanwhile, without holding it in memory. */
export async function writeBackup(file: string, now: Date = new Date()): Promise<void> {
  await transaction(async () => {
    await run("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await pipeline(Readable.from(lines(now)), createGzip(), createWriteStream(file, { mode: 0o600 }));
  });
}

export interface BackupStatus {
  /** Day of the last copy, `YYYY-MM-DD`. */
  last?: string | undefined;
  problem?: string | undefined;
}

let status: BackupStatus = {};

export function backupStatus(): BackupStatus {
  return status;
}

const dayOf = (key: string) => /(\d{4}-\d{2}-\d{2})\.jsonl\.gz$/.exec(key)?.[1];

/** Keys of the stored copies, oldest first. */
export async function listBackups(): Promise<string[]> {
  return (await listFiles(PREFIX)).filter((key) => dayOf(key)).sort();
}

/** Stores the copy of today unless there is one, and deletes the oldest ones. Never fails. */
export async function dailyBackup(now: Date = new Date()): Promise<BackupStatus> {
  const today = now.toISOString().slice(0, 10);
  if (status.last === today && !status.problem) return status;

  const temporary = join(dataDirectory(), `backup-${randomUUID()}.tmp`);
  try {
    const stored = await listBackups();
    const key = `${PREFIX}qualnexa-${today}.jsonl.gz`;

    // An empty database (a new one, waiting for a restore) must never push out the good copies.
    if (!await one("SELECT 1 AS found FROM users LIMIT 1")) return status = { last: dayOf(stored.at(-1) ?? "") };

    if (!stored.includes(key)) {
      await mkdir(dataDirectory(), { recursive: true });
      await writeBackup(temporary, now);
      await storeFile(key, { path: temporary });
      stored.push(key);
    }
    for (const old of stored.sort().slice(0, -KEEP)) await removeFile(old);
    status = { last: today };
  } catch (error) {
    status = { ...status, problem: error instanceof StorageUnavailableError ? error.reason : error instanceof Error ? error.message : "unexpected error" };
  } finally {
    await rm(temporary, { force: true });
  }
  return status;
}

export class BackupError extends Error {}

/** Puts a backup in an empty database, all or nothing, and leaves it open with the current schema. */
export async function restoreBackup(compressed: Readable, target: DatabaseTarget): Promise<{ createdAt: string; rows: Record<string, number> }> {
  const gunzip = createGunzip();
  // Passes read errors on: otherwise the reader below would wait forever.
  compressed.on("error", (error) => gunzip.destroy(error));
  const reader = createInterface({ input: compressed.pipe(gunzip), crlfDelay: Number.POSITIVE_INFINITY });
  const content = (async function* () {
    // Rejects with the error of the stream, not only with the end of the lines.
    const failed = new Promise<never>((_resolve, reject) => gunzip.once("error", reject));
    failed.catch(() => undefined);
    const iterator = reader[Symbol.asyncIterator]();
    for (;;) {
      const next = await Promise.race([iterator.next(), failed]);
      if (next.done) return;
      yield JSON.parse(next.value) as unknown;
    }
  })();

  let header: Header | undefined;
  try {
    header = (await content.next()).value as Header | undefined;
  } catch {
    // Not compressed, or not text of ours.
  }
  if (header?.qualnexaBackup !== 1) throw new BackupError("This file is not a Qualnexa backup.");
  if (header.schema > MIGRATIONS.length) throw new BackupError("The backup comes from a newer version of Qualnexa: update this one first.");
  const { createdAt, schema } = header;

  // First the tables as they were when it was made; the later changes are applied to its data.
  await openDatabase(target, MIGRATIONS.slice(0, schema)).catch(async (error: unknown) => {
    await closeDatabase();
    throw error instanceof Error && /newer version/.test(error.message)
      ? new BackupError("This database was already started by a newer version: restore into a new, empty one.")
      : error;
  });

  const rows: Record<string, number> = {};
  await transaction(async () => {
    const known = await tables();
    for (const table of known) {
      if (await one(`SELECT 1 AS found FROM ${table} LIMIT 1`)) throw new BackupError("The database is not empty. A backup is only restored into an empty one, so nothing can be overwritten.");
    }

    let total = 0;
    let complete = false;
    for await (const line of content) {
      if (!Array.isArray(line)) {
        complete = (line as { end?: boolean; rows?: number }).end === true && (line as { rows?: number }).rows === total;
        break;
      }
      const [table, row] = line as [string, Record<string, SqlValue>];
      const columns = Object.keys(row);
      if (!known.includes(table) || columns.some((name) => !/^[a-z_]+$/.test(name))) throw new BackupError("The backup has content this version does not know.");
      await run(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...Object.values(row));
      rows[table] = (rows[table] ?? 0) + 1;
      total += 1;
    }
    if (!complete) throw new BackupError("The backup is cut: nothing was restored.");
  }, "restore");

  await migrate();
  return { createdAt, rows };
}
