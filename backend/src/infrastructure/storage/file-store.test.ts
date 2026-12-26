import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { after, test } from "node:test";

import { startFakeS3 } from "../../test-support/fake-s3.js";
import { StorageRejectedError, StorageUnavailableError, type FileStore } from "./file-store.js";
import { LocalFileStore } from "./local-file-store.js";
import { S3FileStore } from "./s3-file-store.js";

const root = await mkdtemp(join(tmpdir(), "qualnexa-files-"));
const s3 = await startFakeS3();
after(async () => {
  await s3.close();
  await rm(root, { recursive: true, force: true });
});

const stores: [string, FileStore][] = [
  ["folder", new LocalFileStore(join(root, "store"))],
  ["s3", new S3FileStore(s3.target)],
];

const read = async (store: FileStore, key: string) => {
  const file = await store.open(key);
  return file ? { text: (await buffer(file.stream)).toString(), size: file.sizeBytes } : undefined;
};

for (const [name, store] of stores) {
  test(`${name}: stores, replaces, reads and removes files`, async () => {
    const source = join(root, "source.txt");
    await writeFile(source, "from disk");

    await store.put("artifacts/e1/a.txt", { path: source });
    assert.deepEqual(await read(store, "artifacts/e1/a.txt"), { text: "from disk", size: 9 });

    await store.put("artifacts/e1/a.txt", { content: Buffer.from("new") });
    assert.deepEqual(await read(store, "artifacts/e1/a.txt"), { text: "new", size: 3 });

    await store.put("artifacts/e1/empty.txt", { content: Buffer.alloc(0) });
    assert.deepEqual(await read(store, "artifacts/e1/empty.txt"), { text: "", size: 0 });

    assert.equal(await store.open("artifacts/e1/missing.txt"), undefined);
    assert.equal(await store.open("artifacts/e1"), undefined, "a folder is not a file");

    await store.remove("artifacts/e1/a.txt");
    await store.remove("artifacts/e1/a.txt");
    assert.equal(await store.open("artifacts/e1/a.txt"), undefined);
  });

  test(`${name}: names with spaces, accents and symbols`, async () => {
    const key = "artifacts/e2/captura año 100% #1 + (final) & más's.png";
    await store.put(key, { content: Buffer.from("x") });
    assert.equal((await read(store, key))?.text, "x");
  });

  test(`${name}: removes everything under a prefix and nothing else`, async () => {
    for (const key of ["artifacts/p/1", "artifacts/p/2 & más's 100%+.png", "artifacts/p/sub/3", "artifacts/p2/4"]) {
      await store.put(key, { content: Buffer.from("x") });
    }
    await store.remove("artifacts/p/");
    await store.remove("artifacts/p/");
    assert.equal(await store.open("artifacts/p/sub/3"), undefined);
    assert.equal((await read(store, "artifacts/p2/4"))?.text, "x");
  });

  test(`${name}: a key never leaves the store`, async () => {
    for (const key of ["../x", "artifacts/../../x", "/etc/passwd", "a//b", "a/./b", ""]) {
      await assert.rejects(async () => store.open(key), /Invalid file key/, key);
      await assert.rejects(async () => store.put(key, { content: Buffer.from("x") }), /Invalid file key/, key);
      await assert.rejects(async () => store.remove(key), /Invalid file key/, key);
    }
  });
}

test("folder: a failed write leaves nothing behind", async () => {
  const store = new LocalFileStore(join(root, "partial"));
  await assert.rejects(store.put("a/b.txt", { path: join(root, "does-not-exist") }));
  assert.deepEqual(await readdir(join(root, "partial", "a")), []);
});

test("s3: tells a refusal from an outage, and never shows the keys", async () => {
  const store = new S3FileStore(s3.target);

  s3.failWith({ status: 403, code: "SignatureDoesNotMatch" });
  await assert.rejects(store.check(), (error: unknown) => {
    assert.ok(error instanceof StorageRejectedError);
    assert.equal(error.reason, "SignatureDoesNotMatch");
    assert.doesNotMatch(JSON.stringify([error.message, error.reason, String(error.cause)]), /test-secret|test-access/);
    return true;
  });

  s3.failWith({ status: 404, code: "NoSuchBucket" });
  await assert.rejects(store.open("a"), StorageRejectedError, "a missing bucket is not a missing file");

  s3.failWith({ status: 503, code: "SlowDown" });
  await assert.rejects(store.open("a"), (error: unknown) => error instanceof StorageUnavailableError && !(error instanceof StorageRejectedError) && error.statusCode === 503);

  s3.failWith(undefined);
  await store.check();
  assert.ok(s3.requests.every((request) => request.authorization.startsWith("AWS4-HMAC-SHA256 ")));

  const closed = await startFakeS3();
  await closed.close();
  const nobody = new S3FileStore(closed.target);
  await assert.rejects(nobody.open("a"), (error: unknown) => error instanceof StorageUnavailableError && error.reason === "ECONNREFUSED");
});

test("s3: a service that ignores deletions is reported instead of asked forever", async () => {
  const store = new S3FileStore(s3.target);
  await store.put("artifacts/k/1", { content: Buffer.from("x") });
  s3.ignoreDeletes(true);
  await assert.rejects(store.remove("artifacts/k/"), (error: unknown) => error instanceof StorageUnavailableError && error.reason === "DeleteIgnored");
  s3.ignoreDeletes(false);
});
