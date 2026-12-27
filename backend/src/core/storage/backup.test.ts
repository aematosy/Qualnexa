import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { after, afterEach, beforeEach, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";

import { all, one, run } from "../../infrastructure/persistence/database.js";
import { S3FileStore } from "../../infrastructure/storage/s3-file-store.js";
import { startFakeS3 } from "../../test-support/fake-s3.js";
import { closeTempDatabase, useTempDatabase } from "../../test-support/temp-database.js";
import { dailyBackup, listBackups, restoreBackup, writeBackup } from "./backup.js";
import { configureRemoteStore, openFile } from "./execution-files.js";

const directory = mkdtempSync(join(tmpdir(), "qnx-backup-"));
process.env.QUALNEXA_DATA_DIR = directory;
const NOW = "2026-01-01T00:00:00.000Z";

beforeEach(async () => { await useTempDatabase(); });
afterEach(() => configureRemoteStore(undefined));
after(async () => {
  await closeTempDatabase();
  rmSync(directory, { recursive: true, force: true });
});

async function fill(): Promise<void> {
  await run("INSERT INTO users (workspace_id, id, email, name, password_hash, role, status, created_at) VALUES ('initial', 'u1', 'ana@team.test', 'Ana ñ 🙂', 'hash', 'ADMIN', 'ACTIVE', ?)", NOW);
  await run("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES ('SESSION-HASH', 'u1', ?, ?, ?)", NOW, NOW, NOW);
  await run("INSERT INTO auth_tokens (id, token_hash, kind, email, created_at, expires_at) VALUES ('t', 'LINK-HASH', 'INVITE', 'b@team.test', ?, ?)", NOW, NOW);
  // More rows than a page, inserted in an order that is not the one of their ids.
  for (let index = 250; index > 0; index -= 1) await run("INSERT INTO projects (workspace_id, id, location, manifest, created_at, updated_at) VALUES ('initial', ?, ?, ?, ?, ?)", `p${index}`, `ci:${index}`, "{\"a\":\"line\\nbreak\"}", NOW, NOW);
  await run("INSERT INTO notification_rules (workspace_id, id, name, enabled, events, filters, pass_rate_threshold, channel_ids, include_ai, created_at, updated_at) VALUES ('initial', 'r', 'n', 1, '[]', '{}', 92.5, '[]', 0, ?, ?)", NOW, NOW);
}

const snapshot = async () => [
  await all("SELECT * FROM users"),
  await all("SELECT id, location, manifest FROM projects ORDER BY position"),
  await all("SELECT * FROM notification_rules"),
];

test("a restored copy has the same data in the same order, without sessions or links", async () => {
  await fill();
  const before = await snapshot();
  const file = join(directory, "copy.jsonl.gz");
  await writeBackup(file, new Date(NOW));

  const text = gunzipSync(readFileSync(file)).toString();
  assert.doesNotMatch(text, /SESSION-HASH|LINK-HASH/);

  const { createdAt, rows } = await restoreBackup(Readable.from([readFileSync(file)]), { memory: true });
  assert.equal(createdAt, NOW);
  assert.deepEqual(rows, { notification_rules: 1, projects: 250, users: 1 });
  assert.deepEqual(await snapshot(), before);
  // The restored database keeps working: new rows go after the copied ones.
  await run("INSERT INTO projects (workspace_id, id, location, manifest, created_at, updated_at) VALUES ('initial', 'new', 'ci:new', '{}', ?, ?)", NOW, NOW);
  assert.equal((await one<{ id: string }>("SELECT id FROM projects ORDER BY position DESC LIMIT 1"))?.id, "new");
  await closeTempDatabase();
});

test("a cut, foreign or newer file restores nothing", async () => {
  await fill();
  const file = join(directory, "copy2.jsonl.gz");
  await writeBackup(file);
  const whole = readFileSync(file);
  const text = gunzipSync(whole).toString();
  const restore = (content: Buffer) => restoreBackup(Readable.from([content]), { memory: true });

  await assert.rejects(restore(whole.subarray(0, whole.length - 200)));
  await assert.rejects(restore(gzipSync(text.split("\n").slice(0, 20).join("\n"))), /cut/);
  await assert.rejects(restore(gzipSync("{\"something\":1}\n")), /not a Qualnexa backup/);
  await assert.rejects(restore(Buffer.from("plain text")), /not a Qualnexa backup/);
  await assert.rejects(restore(gzipSync(text.replace(/"schema":\d+/, "\"schema\":99"))), /newer version/);
  await assert.rejects(restore(gzipSync(text.replace("[\"users\"", "[\"users; DROP TABLE users\""))), /does not know/);
  assert.equal((await one<{ total: number }>("SELECT COUNT(*)::int AS total FROM projects"))?.total, 0);
  await closeTempDatabase();
});

test("one copy a day in the storage, the last seven", async () => {
  const s3 = await startFakeS3();
  try {
    configureRemoteStore(new S3FileStore(s3.target));
    const day = (index: number) => new Date(Date.UTC(2026, 0, index, 12));

    // A new, empty database never replaces the good copies.
    s3.files.set("backups/qualnexa-2025-12-31.jsonl.gz", Buffer.from("good"));
    await dailyBackup(day(1));
    assert.deepEqual(await listBackups(), ["backups/qualnexa-2025-12-31.jsonl.gz"]);

    await fill();
    for (let index = 1; index <= 9; index += 1) assert.deepEqual(await dailyBackup(day(index)), { last: `2026-01-0${index}` });
    assert.deepEqual(await listBackups(), [3, 4, 5, 6, 7, 8, 9].map((index) => `backups/qualnexa-2026-01-0${index}.jsonl.gz`));

    const sent = s3.requests.length;
    await dailyBackup(day(9));
    assert.equal(s3.requests.length, sent, "once stored, it does not ask again");

    s3.failWith({ status: 503, code: "SlowDown" });
    assert.deepEqual(await dailyBackup(day(10)), { last: "2026-01-09", problem: "SlowDown" });
    s3.failWith(undefined);
    assert.deepEqual(await dailyBackup(day(10)), { last: "2026-01-10" });
    assert.ok(await openFile("backups/qualnexa-2026-01-10.jsonl.gz"));
  } finally {
    await s3.close();
  }
});
