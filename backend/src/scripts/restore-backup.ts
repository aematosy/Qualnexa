/**
 * Restores a backup into the empty database of DATABASE_URL.
 *
 *   npm --prefix backend run restore                      the last copy of the storage
 *   npm --prefix backend run restore -- 2026-12-25        the copy of that day
 *   npm --prefix backend run restore -- path/copy.jsonl.gz   a downloaded file
 */
import { createReadStream, existsSync } from "node:fs";
import { resolve } from "node:path";

import { databaseTarget } from "../config/database-target.js";
import { storageTarget } from "../config/storage-target.js";
import { listBackups, restoreBackup } from "../core/storage/backup.js";
import { configureRemoteStore, openFile } from "../core/storage/execution-files.js";
import { closeDatabase } from "../infrastructure/persistence/database.js";
import { S3FileStore } from "../infrastructure/storage/s3-file-store.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file: rely on the environment.
}

async function find(wanted: string | undefined) {
  if (wanted && existsSync(resolve(wanted))) return { name: wanted, stream: createReadStream(resolve(wanted)) };

  const target = storageTarget();
  if (target) configureRemoteStore(new S3FileStore(target));

  const stored = await listBackups();
  const key = wanted ? stored.find((item) => item.includes(wanted)) : stored.at(-1);
  if (!key) throw new Error(stored.length > 0 ? `There is no such backup. Available: ${stored.join(", ")}` : "There are no backups in the storage.");
  const file = await openFile(key);
  if (!file) throw new Error("The backup could not be opened.");
  return { name: key, stream: file.stream };
}

try {
  const { name, stream } = await find(process.argv[2]);
  const { createdAt, rows } = await restoreBackup(stream, databaseTarget());
  console.log(`Restored ${name}, made on ${createdAt}:`);
  for (const [table, count] of Object.entries(rows)) console.log(`  ${table}: ${count}`);
  console.log("Everyone has to sign in again. Use the same QUALNEXA_SECRET_KEY as before, or the saved secrets cannot be read.");
} catch (error) {
  console.error(`Nothing was restored: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
