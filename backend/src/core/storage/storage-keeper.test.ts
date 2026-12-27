import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buffer } from "node:stream/consumers";
import { after, afterEach, beforeEach, test } from "node:test";

import { artifactsDirectoryFor } from "../../config/artifacts-dir.js";
import { one, run } from "../../infrastructure/persistence/database.js";
import { S3FileStore } from "../../infrastructure/storage/s3-file-store.js";
import { startFakeS3 } from "../../test-support/fake-s3.js";
import { useTempDatabase } from "../../test-support/temp-database.js";
import { appendLogEntries, readLastLogEntries, readLogEntries, resetLogMemory } from "../execution/execution-log-store.js";
import { getExecutionJob, resetExecutionMemory, saveExecutionJob } from "../execution/execution-store.js";
import type { ExecutionJob } from "../execution/model.js";
import { updateSettings } from "../settings/settings-store.js";
import { configureRemoteStore, openArtifact } from "./execution-files.js";
import { retentionDays, storageProblem, storeFinishedExecution, sweepStorage } from "./storage-keeper.js";
import { registerCiProject } from "../project/ci-project.js";
import { INITIAL_WORKSPACE, newWorkspace } from "../workspaces/workspace.js";

const OWNER = { workspace: INITIAL_WORKSPACE, owner: true };

const previous = process.env.QUALNEXA_DATA_DIR;
const s3 = await startFakeS3();
let directory = "";

beforeEach(async () => {
  await useTempDatabase();
  directory = await mkdtemp(join(tmpdir(), "qualnexa-keeper-"));
  process.env.QUALNEXA_DATA_DIR = directory;
  s3.files.clear();
});
afterEach(async () => {
  s3.failWith(undefined);
  configureRemoteStore(undefined);
  resetLogMemory();
  resetExecutionMemory();
  await sweepStorage();
  await rm(directory, { recursive: true, force: true });
});
after(async () => {
  await s3.close();
  if (previous === undefined) delete process.env.QUALNEXA_DATA_DIR;
  else process.env.QUALNEXA_DATA_DIR = previous;
});

const useS3 = () => configureRemoteStore(new S3FileStore(s3.target));
const HOUR = 3_600_000;

async function finished(id: string, files: Record<string, string>, options: { at?: Date; listed?: string[]; lines?: number } = {}): Promise<ExecutionJob> {
  const at = options.at ?? new Date(Date.now() - HOUR);
  for (const [path, content] of Object.entries(files)) {
    const file = join(artifactsDirectoryFor(id), path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  appendLogEntries(id, Array.from({ length: options.lines ?? 5 }, (_, index) => ({ stream: "stdout" as const, text: `línea ${index + 1}\n"x"` })), at.getTime());
  return saveExecutionJob({
    id, planId: "p", projectId: "project", projectName: "Project", frameworks: ["Pytest"],
    status: "PASSED", lifecycleStatus: "COMPLETED", trigger: "MANUAL",
    startedAt: at.toISOString(), finishedAt: at.toISOString(),
    artifacts: (options.listed ?? Object.keys(files)).map((path) => ({ name: path.split("/").at(-1) ?? path, relativePath: path, sizeBytes: 1 })),
  }, at.getTime());
}

const textOf = async (id: string, path: string) => {
  const file = await openArtifact(id, path);
  return file && (await buffer(file.stream)).toString();
};
const logRows = async (id: string) => (await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM execution_logs WHERE execution_id = ?", id))?.n;

test("in the data directory, files stay where they were and the log leaves the database", async () => {
  const job = await finished("e1", { "report/index.html": "<h1>ok</h1>" });
  const before = await readLogEntries("e1", 0, 100);

  await storeFinishedExecution(job);

  assert.equal(await textOf("e1", "report/index.html"), "<h1>ok</h1>");
  assert.equal(await logRows("e1"), 0);
  assert.ok(existsSync(join(directory, "logs", "e1.jsonl.gz")));
  assert.deepEqual(await readLogEntries("e1", 0, 100), before);
  assert.deepEqual((await readLogEntries("e1", 2, 2)).entries.map((entry) => entry.seq), [3, 4]);
  assert.equal((await readLogEntries("e1", 2, 2)).hasMore, true);
  assert.deepEqual((await readLogEntries("e1", 5, 2)), { entries: [], hasMore: false });
  assert.deepEqual((await readLastLogEntries("e1", 2)).map((entry) => entry.seq), [4, 5]);
});

test("with S3, losing the disk of the server loses nothing", async () => {
  useS3();
  const job = await finished("e2", { "shot 1.png": "png", "sub/data.json": "{}" });
  await storeFinishedExecution(job);
  assert.equal(existsSync(artifactsDirectoryFor("e2")), false, "the server keeps no copy");

  await rm(directory, { recursive: true, force: true });
  resetLogMemory();

  assert.equal(await textOf("e2", "shot 1.png"), "png");
  assert.equal(await textOf("e2", "sub/data.json"), "{}");
  assert.equal((await readLogEntries("e2", 0, 100)).entries.length, 5);
  assert.equal(await textOf("e2", "other.png"), undefined);
});

test("a bundle is uploaded without the files it already contains", async () => {
  useS3();
  await storeFinishedExecution(await finished("e3", { "report.zip": "zip", "html/a.html": "a", "html/b.html": "b" }, { listed: ["report.zip"] }));
  assert.deepEqual([...s3.files.keys()].sort(), ["artifacts/e3/report.zip", "logs/e3.jsonl.gz"]);
});

test("during an outage files and logs are served from the server, and stored when it is over", async () => {
  useS3();
  s3.failWith({ status: 503, code: "SlowDown" });
  await storeFinishedExecution(await finished("e4", { "report.html": "ok" }));

  assert.equal((await getExecutionJob(INITIAL_WORKSPACE, "e4"))?.status, "PASSED");
  assert.equal(await textOf("e4", "report.html"), "ok");
  assert.equal((await readLogEntries("e4", 0, 100)).entries.length, 5);
  assert.equal(await logRows("e4"), 5);
  assert.equal(storageProblem()?.reason, "SlowDown");
  assert.equal((await sweepStorage())?.reason, "SlowDown");

  s3.failWith(undefined);
  assert.equal(await sweepStorage(), undefined);
  assert.equal(storageProblem(), undefined);
  assert.deepEqual([...s3.files.keys()].sort(), ["artifacts/e4/report.html", "logs/e4.jsonl.gz"]);
  assert.equal(existsSync(artifactsDirectoryFor("e4")), false);

  // Stored files cannot be read during an outage: that is not "it does not exist".
  s3.failWith({ status: 500, code: "InternalError" });
  await assert.rejects(openArtifact("e4", "report.html"), { statusCode: 503 });
  await assert.rejects(readLogEntries("e4", 0, 10), { statusCode: 503 });
  s3.failWith(undefined);
  assert.equal((await readLogEntries("e4", 0, 10)).entries.length, 5, "a failed read is not remembered");
});

test("configuring S3 later moves what was in the data directory", async () => {
  await storeFinishedExecution(await finished("e5", { "report.html": "old" }));
  useS3();
  assert.equal(await textOf("e5", "report.html"), "old");

  await sweepStorage();
  assert.deepEqual([...s3.files.keys()].sort(), ["artifacts/e5/report.html", "logs/e5.jsonl.gz"]);
  resetLogMemory();
  await rm(directory, { recursive: true, force: true });
  assert.equal(await textOf("e5", "report.html"), "old");
  assert.equal((await readLogEntries("e5", 0, 10)).entries.length, 5);
});

test("the sweep leaves alone runs in progress and folders it does not know", async () => {
  useS3();
  const running = await finished("e6", { "partial.html": "…" });
  await run("DELETE FROM executions WHERE id = 'e6'");
  resetExecutionMemory();
  appendLogEntries("e6", [{ stream: "stdout", text: "working" }]);
  await saveExecutionJob({ ...running, status: "RUNNING", finishedAt: undefined });
  await mkdir(artifactsDirectoryFor("unknown"), { recursive: true });
  await writeFile(join(artifactsDirectoryFor("unknown"), "x"), "x");

  assert.equal(await sweepStorage(), undefined);
  assert.equal(s3.files.size, 0);
  assert.ok(existsSync(join(artifactsDirectoryFor("unknown"), "x")));
  assert.ok(existsSync(join(artifactsDirectoryFor("e6"), "partial.html")));
});

test("a sweep stores the logs of more executions than fit in one batch", async () => {
  for (let index = 0; index < 120; index += 1) await finished(`many-${index}`, {}, { lines: 1 });
  await sweepStorage();
  assert.equal((await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM execution_logs"))?.n, 0);
});

test("nothing is deleted for its age by default, or with an invalid number of days", async () => {
  await finished("old", { "report.html": "ok" }, { at: new Date(Date.now() - 3_000 * 24 * HOUR) });
  await sweepStorage();
  assert.equal(await textOf("old", "report.html"), "ok");
  assert.equal((await readLogEntries("old", 0, 10)).entries.length, 5);
  assert.deepEqual(["", undefined, "0", "-1", "abc", "1.5", "30"].map(retentionDays), [undefined, undefined, undefined, undefined, undefined, undefined, 30]);
});

for (const remote of [false, true]) {
  test(`${remote ? "S3" : "folder"}: past their retention, files and logs go and the run stays`, async () => {
    if (remote) useS3();
    const day = 24 * HOUR;
    for (const [id, days] of [["d31", 31], ["d29", 29]] as const) {
      await storeFinishedExecution(await finished(id, { "a.html": id, "b.png": id }, { at: new Date(Date.now() - days * day) }));
    }
    await updateSettings(OWNER, { QUALNEXA_FILES_RETENTION_DAYS: 30, QUALNEXA_LOGS_RETENTION_DAYS: "30" }, "admin@example.com");
    assert.equal(await sweepStorage(), undefined);
    await sweepStorage();

    const old = await getExecutionJob(INITIAL_WORKSPACE, "d31");
    assert.equal(old?.status, "PASSED");
    assert.deepEqual(old?.artifacts, []);
    assert.ok(old?.filesExpiredAt);
    assert.equal(await textOf("d31", "a.html"), undefined);
    assert.deepEqual(await readLogEntries("d31", 0, 10), { entries: [], hasMore: false, expired: true });
    assert.deepEqual(await readLastLogEntries("d31", 10), []);

    assert.equal((await getExecutionJob(INITIAL_WORKSPACE, "d29"))?.artifacts.length, 2);
    assert.equal(await textOf("d29", "b.png"), "d29");
    assert.equal((await readLogEntries("d29", 0, 10)).entries.length, 5);
    if (remote) assert.deepEqual([...s3.files.keys()].sort(), ["artifacts/d29/a.html", "artifacts/d29/b.png", "logs/d29.jsonl.gz"]);
    else assert.equal(existsSync(artifactsDirectoryFor("d31")), false);
  });
}

test("the spaces with limits lose their old files and logs; the initial one keeps them", async () => {
  await registerCiProject(newWorkspace(), "theirs").then(({ id }) => run("UPDATE projects SET id = 'theirs' WHERE id = ?", id));
  const at = new Date(Date.now() - 15 * 24 * HOUR);
  await storeFinishedExecution(await finished("mine", { "a.html": "mine" }, { at }));
  const theirs = await finished("theirs", { "a.html": "theirs" }, { at });
  await run("UPDATE executions SET workspace_id = (SELECT workspace_id FROM projects WHERE id = 'theirs') WHERE id = 'theirs'");
  await storeFinishedExecution(theirs);

  assert.equal(await sweepStorage(), undefined);
  assert.equal(await textOf("mine", "a.html"), "mine");
  assert.equal(await textOf("theirs", "a.html"), undefined);
  assert.equal((await readLogEntries("theirs", 0, 10)).expired, true);
  assert.equal((await readLogEntries("mine", 0, 10)).entries.length, 5);
});

test("a run published late is kept from the day it was published", async () => {
  const job = await finished("late", { "a.html": "ok" });
  await saveExecutionJob({ ...job, finishedAt: "2020-01-01T00:00:00.000Z" });
  await updateSettings(OWNER, { QUALNEXA_FILES_RETENTION_DAYS: 1 }, "admin@example.com");
  await sweepStorage();
  assert.equal(await textOf("late", "a.html"), "ok");
});
