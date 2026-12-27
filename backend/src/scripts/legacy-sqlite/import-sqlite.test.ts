import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { getExecutionJob, listExecutions } from "../../core/execution/execution-store.js";
import { readLogEntries } from "../../core/execution/execution-log-store.js";
import { all, run } from "../../infrastructure/persistence/database.js";
import { useTempDatabase } from "../../test-support/temp-database.js";
import { importSqlite } from "./import-sqlite.js";
import { migrate } from "./schema.js";
import { INITIAL_WORKSPACE } from "../../core/workspaces/workspace.js";

let folder: string;
let file: string;
const sha = () => createHash("sha256").update(readFileSync(file)).digest("hex");

beforeEach(async () => {
  await useTempDatabase();
  folder = mkdtempSync(join(tmpdir(), "qualnexa-import-test-"));
  file = join(folder, "qualnexa.db");
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** The database of the first Qualnexa: logs and environment inside the JSON. */
function firstVersion(): void {
  const db = new DatabaseSync(file);
  migrate(db, 1);
  db.prepare("INSERT INTO projects (id, location, manifest, created_at, updated_at) VALUES ('p', '/x', '{}', 'now', 'now')").run();
  db.prepare("INSERT INTO executions (id, project_id, status, trigger, created_at, started_at, finished_at, data) VALUES ('e', 'p', 'FAILED', 'MANUAL', ?, ?, NULL, ?)").run(
    "2026-12-05T09:00:00.000Z",
    "2026-12-05T10:00:00.000Z",
    JSON.stringify({ id: "e", projectId: "p", status: "FAILED", environment: "qa", frameworks: [], artifacts: [], startedAt: "2026-12-05T10:00:00.000Z", stdout: "one\r\ntwo", stderr: "boom\n" }),
  );
  db.close();
}

test("brings a database of any version without touching it", async () => {
  firstVersion();
  const before = sha();

  const copied = await importSqlite(file);
  assert.deepEqual([copied.projects, copied.executions, copied.execution_logs], [1, 1, 3]);
  assert.equal(sha(), before);

  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, "e"))?.status, "FAILED");
  assert.deepEqual((await listExecutions(INITIAL_WORKSPACE, { environment: "qa" }, 10)).items.map((item) => item.id), ["e"]);
  assert.deepEqual((await readLogEntries("e", 0, 10)).entries.map((entry) => [entry.stream, entry.text]), [["stdout", "one"], ["stdout", "two"], ["stderr", "boom"]]);
});

test("does not mix with existing data nor leave a half copy", async () => {
  firstVersion();
  await run("INSERT INTO settings (workspace_id, key, value, secret, updated_at) VALUES ('initial', 'k', 'v', 0, 'now')");
  await assert.rejects(importSqlite(file), /already has data/);
  assert.deepEqual(await all("SELECT * FROM projects"), []);
});

test("refuses a file that is not a Qualnexa database", async () => {
  await assert.rejects(importSqlite(file), /does not exist/);
  writeFileSync(file, "not a database at all, just some text".repeat(50));
  await assert.rejects(importSqlite(file));
  rmSync(file);
  new DatabaseSync(file).close();
  await assert.rejects(importSqlite(file), /not a Qualnexa database|damaged/);
});
