import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  mkdtempSync,
  rmSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  DatabaseSync,
} from "node:sqlite";

import {
  closeDatabase,
  getDatabase,
  migrate,
  openDatabase,
  schemaVersion,
} from "./database.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

let current: ReturnType<typeof useTempDatabase> | undefined;

afterEach(() => {
  current?.dispose();
  current = undefined;
});

test("creates the current schema", () => {
  current = useTempDatabase();

  const tables =
    getDatabase()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name",
      )
      .all()
      .map((row) => (row as { name: string }).name);

  for (const name of ["projects", "execution_preferences", "executions", "executions_by_project", "execution_logs", "ai_analyses", "ai_analyses_by_subject", "ai_conversations", "ingest_tokens", "executions_by_external_id", "users", "user_identities", "sessions", "auth_tokens", "settings", "notification_channels", "notification_rules", "notification_deliveries"]) {
    assert.ok(tables.includes(name), `missing ${name}`);
  }

  assert.equal(schemaVersion(), 6);
});

test("reopening does not re-run migrations or lose data", () => {
  current = useTempDatabase();

  getDatabase()
    .prepare(
      "INSERT INTO projects (id, location, manifest, created_at, updated_at) VALUES ('p1', '/x', '{}', 'now', 'now')",
    )
    .run();

  current.reopen();

  assert.equal(schemaVersion(), 6);

  const row =
    getDatabase()
      .prepare("SELECT id FROM projects")
      .get() as { id: string } | undefined;

  assert.equal(row?.id, "p1");
});

test("v2 migration turns stored stdout/stderr into log entries", () => {
  const directory = mkdtempSync(join(tmpdir(), "qualnexa-test-"));
  const path = join(directory, "qualnexa.db");

  try {
    const v1 = new DatabaseSync(path);
    migrate(v1, 1);

    const insert = v1.prepare(
      "INSERT INTO executions (id, project_id, status, trigger, created_at, started_at, finished_at, data) VALUES (?, 'p', ?, 'MANUAL', ?, ?, NULL, ?)",
    );

    insert.run("with-logs", "FAILED", "2026-12-05T09:00:00.000Z", "2026-12-05T10:00:00.000Z",
      JSON.stringify({ id: "with-logs", startedAt: "2026-12-05T10:00:00.000Z", stdout: "one\r\ntwo\nthree", stderr: "boom\n" }));
    insert.run("no-logs", "QUEUED", "2026-12-05T09:00:00.000Z", null,
      JSON.stringify({ id: "no-logs", stdout: "", stderr: "" }));
    v1.close();

    openDatabase(path);

    assert.equal(schemaVersion(), 6);

    const entries = getDatabase()
      .prepare("SELECT seq, timestamp, stream, text FROM execution_logs WHERE execution_id = 'with-logs' ORDER BY seq")
      .all()
      .map((row) => ({ ...(row as object) }));

    assert.deepEqual(entries, [
      { seq: 1, timestamp: "2026-12-05T10:00:00.000Z", stream: "stdout", text: "one" },
      { seq: 2, timestamp: "2026-12-05T10:00:00.000Z", stream: "stdout", text: "two" },
      { seq: 3, timestamp: "2026-12-05T10:00:00.000Z", stream: "stdout", text: "three" },
      { seq: 4, timestamp: "2026-12-05T10:00:00.000Z", stream: "stderr", text: "boom" },
    ]);

    const data = (id: string) => JSON.parse(
      (getDatabase().prepare("SELECT data FROM executions WHERE id = ?").get(id) as { data: string }).data,
    ) as Record<string, unknown>;

    assert.deepEqual(data("with-logs"), { id: "with-logs", startedAt: "2026-12-05T10:00:00.000Z" });
    assert.deepEqual(data("no-logs"), { id: "no-logs" });
    assert.equal(
      (getDatabase().prepare("SELECT COUNT(*) AS n FROM execution_logs WHERE execution_id = 'no-logs'").get() as { n: number }).n,
      0,
    );
  } finally {
    closeDatabase();
    rmSync(directory, { recursive: true, force: true });
  }
});
