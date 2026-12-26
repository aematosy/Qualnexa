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
  run("INSERT INTO settings (key, value, secret, updated_at) VALUES (?, ?, 0, 'now')", key, value);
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
