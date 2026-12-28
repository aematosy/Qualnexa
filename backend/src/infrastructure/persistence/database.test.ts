import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";

import { closeTempDatabase, useTempDatabase } from "../../test-support/temp-database.js";
import {
  all,
  closeDatabase,
  DatabaseUnavailableError,
  isUniqueViolation,
  migrate,
  one,
  openDatabase,
  run,
  schemaVersion,
  transaction,
  whenAvailable,
} from "./database.js";
import { lockDirectory } from "./directory-lock.js";
import { MIGRATIONS } from "./schema.js";

const setting = (key: string, value = "v") =>
  run("INSERT INTO settings (workspace_id, key, value, secret, updated_at) VALUES ('initial', ?, ?, 0, 'now')", key, value);
const keys = async () => (await all<{ key: string }>("SELECT key FROM settings ORDER BY key")).map((row) => row.key);

let folder: string;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "qualnexa-db-"));
  await useTempDatabase();
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));
after(closeTempDatabase);

test("a transaction is saved whole or not at all, including the ones inside it", async () => {
  await assert.rejects(transaction(async () => {
    await setting("a");
    await transaction(() => setting("b"));
    throw new Error("stop");
  }), /stop/);
  assert.deepEqual(await keys(), []);

  await transaction(async () => {
    await setting("a");
    await transaction(() => setting("b"));
  });
  assert.deepEqual(await keys(), ["a", "b"]);
});

test("transactions with the same lock run one after the other", async () => {
  await setting("counter", "0");
  await Promise.all(Array.from({ length: 10 }, () => transaction(async () => {
    const row = await one<{ value: string }>("SELECT value FROM settings WHERE key = 'counter'");
    await run("UPDATE settings SET value = ? WHERE key = 'counter'", String(Number(row?.value) + 1));
  }, "counter")));
  assert.equal((await one<{ value: string }>("SELECT value FROM settings"))?.value, "10");
});

test("a repeated key is recognised", async () => {
  await setting("a");
  await assert.rejects(setting("a"), isUniqueViolation);
});

test("migrations run once, and one that fails leaves nothing behind", async () => {
  assert.equal(await schemaVersion(), MIGRATIONS.length);
  await migrate();
  assert.equal(await schemaVersion(), MIGRATIONS.length);

  await assert.rejects(migrate([...MIGRATIONS, "CREATE TABLE half (id TEXT);\nSELECT * FROM missing_table;\n"]));
  assert.equal(await schemaVersion(), MIGRATIONS.length);
  await assert.rejects(all("SELECT * FROM half"));
});

test("only a database that does not answer is asked again", async () => {
  let attempts = 0;
  assert.equal(await whenAvailable(async () => {
    attempts += 1;
    if (attempts === 1) throw new DatabaseUnavailableError();
    return "saved";
  }), "saved");
  assert.equal(attempts, 2);
  await assert.rejects(whenAvailable(async () => { throw new Error("wrong"); }), /wrong/);
});

test("a directory has a single owner; one left by a crash is taken over", async () => {
  const file = join(folder, "data.lock");
  const release = await lockDirectory(file, 300, 50);
  await assert.rejects(lockDirectory(file, 300), /already using/);
  release();
  assert.equal(existsSync(file), false);

  // A pid that does not exist, and one that another program has now.
  writeFileSync(file, "2147483646 gone");
  (await lockDirectory(file, 300))();
  writeFileSync(file, `${process.pid} reused`);
  utimesSync(file, new Date(0), new Date(0));
  (await lockDirectory(file, 300))();
});

test("an embedded database keeps its data; a server that does not answer is reported", async () => {
  await closeTempDatabase();
  try {
    await openDatabase({ directory: join(folder, "postgres") });
    await setting("kept");
    await openDatabase({ directory: join(folder, "postgres") });
    assert.deepEqual(await keys(), ["kept"]);

    await assert.rejects(openDatabase({ url: "postgresql://127.0.0.1:1/none" }), DatabaseUnavailableError);
    await assert.rejects(openDatabase({ url: "mysql://127.0.0.1/none" }), /postgresql:\/\//);
  } finally {
    await closeDatabase();
  }
});

test("what there was before the spaces stays together in the initial one", async () => {
  await closeTempDatabase();
  const at = "2026-12-01T00:00:00.000Z";
  try {
    // The last version without spaces, with data of its tables.
    const before = MIGRATIONS.findIndex((sql) => sql.includes("workspace_id"));
    await openDatabase({ directory: join(folder, "earlier") }, MIGRATIONS.slice(0, before));
    await run("INSERT INTO users (id, email, name, role, status, created_at) VALUES ('u', 'ana@a.test', 'Ana', 'ADMIN', 'ACTIVE', ?)", at);
    await run("INSERT INTO auth_tokens (id, token_hash, kind, email, role, created_at, expires_at) VALUES ('i', 'h', 'INVITE', 'b@a.test', 'MEMBER', ?, ?), ('v', 'h2', 'VERIFY_EMAIL', 'ana@a.test', NULL, ?, ?)", at, at, at, at);
    await run("INSERT INTO projects (id, location, manifest, created_at, updated_at) VALUES ('p', 'ci:p', '{}', ?, ?)", at, at);
    await run("INSERT INTO executions (id, project_id, status, trigger, created_at, data) VALUES ('e', 'p', 'PASSED', 'CI', ?, '{}')", at);
    await run("INSERT INTO runners (id, name, platform, prefix, hash, members_can_run, created_at, created_by, device_id) VALUES ('r', 'Mac', 'darwin', 'x', 'y', 0, ?, 'ana', 'd')", at);
    await run("INSERT INTO settings (key, value, secret, updated_at) VALUES ('k', 'v', 0, ?)", at);

    await migrate();
    for (const table of ["users", "projects", "executions", "runners", "settings"]) {
      assert.deepEqual((await all<{ workspace_id: string }>(`SELECT workspace_id FROM ${table}`)).map((row) => row.workspace_id), ["initial"], table);
    }
    // An invitation that was already sent is still to join the team.
    assert.deepEqual(await all("SELECT id, workspace_id, shares FROM auth_tokens ORDER BY id"), [{ id: "i", workspace_id: "initial", shares: 1 }, { id: "v", workspace_id: null, shares: 0 }]);

    await run("INSERT INTO projects (id, workspace_id, location, manifest, created_at, updated_at) VALUES ('p2', 'other', 'ci:p', '{}', ?, ?)", at, at);
    await assert.rejects(run("INSERT INTO projects (id, workspace_id, location, manifest, created_at, updated_at) VALUES ('p3', 'other', 'ci:p', '{}', ?, ?)", at, at), isUniqueViolation);
    await assert.rejects(run("INSERT INTO projects (id, location, manifest, created_at, updated_at) VALUES ('p4', 'ci:q', '{}', ?, ?)", at, at), /workspace_id/);
  } finally {
    await closeDatabase();
  }
});

test("apps that were connected stay connected, each one once, without the code of the tests", async () => {
  await closeTempDatabase();
  await openDatabase({ memory: true }, MIGRATIONS.slice(0, 9));
  try {
    const connection = (id: string, name: string, redirect: string, at: string) => run(
      "INSERT INTO app_connections (id, user_id, client_id, client_name, redirect_uri, code_expires_at, generation, expires_at, created_at) VALUES (?, 'ana', ?, ?, ?, 'x', 1, '2099', ?)", id, id, name, redirect, at,
    );
    await connection("a", "Codex", "http://127.0.0.1:4000/cb", "2026-01-01");
    await connection("b", "Codex", "http://127.0.0.1:5000/cb", "2026-01-02");
    await connection("c", "Claude", "https://claude.ai/api/mcp/auth_callback", "2026-01-03");
    await connection("d", "X", "http://[::1]:5000/cb", "2026-01-04");

    await migrate();
    assert.deepEqual(await all("SELECT id, identity, registration, scopes FROM app_grants ORDER BY id"), [
      ["a", "dcr:Codex|http://127.0.0.1/cb"], ["c", "dcr:Claude|https://claude.ai/api/mcp/auth_callback"], ["d", "dcr:X|http://[::1]/cb"],
    ].map(([id, identity]) => ({ id, identity, registration: "DCR", scopes: "mcp:projects:read mcp:runs:read mcp:reports:read mcp:artifacts:read" })));
    assert.deepEqual(await all("SELECT id, grant_id FROM app_connections ORDER BY id"), [["a", "a"], ["b", "a"], ["c", "c"], ["d", "d"]].map(([id, grant_id]) => ({ id, grant_id })));
    assert.equal((await all("SELECT id FROM app_consents")).length, 3);
  } finally {
    await closeDatabase();
  }
});
