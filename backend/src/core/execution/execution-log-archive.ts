import { buffer } from "node:stream/consumers";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";

import type { ExecutionLogEntry } from "./model.js";
import { all, one, run, transaction } from "../../infrastructure/persistence/database.js";
import { StorageUnavailableError } from "../../infrastructure/storage/file-store.js";
import { openFile, removeFile, storeFile } from "../storage/execution-files.js";

const compress = promisify(gzip);
const decompress = promisify(gunzip);

/**
 * Where the log of an execution is: null while its lines are in the database,
 * STORE once archived, EXPIRED when it was deleted for its age.
 */
export type LogLocation = "STORE" | "EXPIRED" | null;

const keyOf = (executionId: string) => `logs/${executionId}.jsonl.gz`;

export async function logLocation(executionId: string): Promise<LogLocation> {
  return (await one<{ log_location: LogLocation }>("SELECT log_location FROM executions WHERE id = ?", executionId))?.log_location ?? null;
}

const CACHE_MS = 60_000;

// The last archived log read: the UI asks for one log page by page.
let cached: { id: string; entries: Promise<ExecutionLogEntry[]>; timer: NodeJS.Timeout } | undefined;

export function forgetArchivedLogs(): void {
  clearTimeout(cached?.timer);
  cached = undefined;
}

async function load(executionId: string): Promise<ExecutionLogEntry[]> {
  const file = await openFile(keyOf(executionId));
  if (!file) return [];

  let compressed: Buffer;
  try {
    compressed = await buffer(file.stream);
  } catch (error) {
    throw new StorageUnavailableError("interrupted", error);
  }

  const text = (await decompress(compressed)).toString("utf8");
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as ExecutionLogEntry);
}

/** Every entry of an archived log. */
export async function readArchivedLog(executionId: string): Promise<ExecutionLogEntry[]> {
  if (cached?.id === executionId) return cached.entries;
  forgetArchivedLogs();

  const entries = load(executionId);
  const timer = setTimeout(() => {
    if (cached?.entries === entries) cached = undefined;
  }, CACHE_MS);
  timer.unref();
  cached = { id: executionId, entries, timer };

  try {
    return await entries;
  } catch (error) {
    if (cached?.entries === entries) forgetArchivedLogs();
    throw error;
  }
}

/**
 * Compresses the log of a finished execution into the file storage. Its lines
 * leave the database only after the file is stored, together with the note of
 * where the log is: a reader finds them in one place or the other.
 */
export async function archiveLog(executionId: string): Promise<void> {
  const entries = await all<ExecutionLogEntry>(
    `SELECT l.seq, l.timestamp, l.stream, l.text FROM execution_logs l
     JOIN executions e ON e.id = l.execution_id
     WHERE e.id = ? AND e.log_location IS NULL AND e.status NOT IN ('QUEUED', 'RUNNING')
     ORDER BY l.seq`,
    executionId,
  );
  const last = entries.at(-1);
  if (!last) return;

  await storeFile(keyOf(executionId), { content: await compress(Buffer.from(entries.map((entry) => JSON.stringify(entry)).join("\n"))) });

  await transaction(async () => {
    await run("UPDATE executions SET log_location = 'STORE' WHERE id = ? AND log_location IS NULL", executionId);
    await run("DELETE FROM execution_logs WHERE execution_id = ? AND seq <= ?", executionId, last.seq);
  });
}

/** Deletes the log of a finished execution, wherever it is. */
export async function expireLog(executionId: string): Promise<void> {
  await removeFile(keyOf(executionId));
  await transaction(async () => {
    await run("UPDATE executions SET log_location = 'EXPIRED' WHERE id = ?", executionId);
    await run("DELETE FROM execution_logs WHERE execution_id = ?", executionId);
  });
  if (cached?.id === executionId) forgetArchivedLogs();
}
