import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  getDatabase,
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

test("creates the v1 schema", () => {
  current = useTempDatabase();

  const tables =
    getDatabase()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name",
      )
      .all()
      .map((row) => (row as { name: string }).name);

  for (const name of ["projects", "execution_preferences", "executions", "executions_by_project"]) {
    assert.ok(tables.includes(name), `missing ${name}`);
  }

  assert.equal(schemaVersion(), 1);
});

test("reopening does not re-run migrations or lose data", () => {
  current = useTempDatabase();

  getDatabase()
    .prepare(
      "INSERT INTO projects (id, location, manifest, created_at, updated_at) VALUES ('p1', '/x', '{}', 'now', 'now')",
    )
    .run();

  current.reopen();

  assert.equal(schemaVersion(), 1);

  const row =
    getDatabase()
      .prepare("SELECT id FROM projects")
      .get() as { id: string } | undefined;

  assert.equal(row?.id, "p1");
});
