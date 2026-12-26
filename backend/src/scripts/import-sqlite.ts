/**
 * One-off: brings the accounts, projects and runs of a Qualnexa up to 1.13
 * (`qualnexa.db`) into PostgreSQL. Stop the backend first.
 *
 *   npm --prefix backend run import:sqlite [-- path/to/qualnexa.db]
 */
import { join, resolve } from "node:path";

import { dataDirectory } from "../config/data-dir.js";
import { databaseTarget } from "../config/database-target.js";
import { closeDatabase, openDatabase } from "../infrastructure/persistence/database.js";
import { importSqlite } from "./legacy-sqlite/import-sqlite.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file: rely on the environment.
}

const file = resolve(process.argv[2] ?? join(dataDirectory(), "qualnexa.db"));

try {
  await openDatabase(databaseTarget());
  const copied = await importSqlite(file);
  console.log(`Imported from ${file}:`);
  for (const [table, rows] of Object.entries(copied)) if (rows > 0) console.log(`  ${table}: ${rows}`);
  console.log("The original file was not modified.");
} catch (error) {
  console.error(`Nothing was imported: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
