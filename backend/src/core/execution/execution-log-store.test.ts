import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  appendLogEntries,
  closeLogs,
  LOG_FLUSH_INTERVAL_MS,
  LOG_TRUNCATED_MESSAGE,
  MAX_LOG_ENTRIES,
  readLogEntries,
  resetLogMemory,
  resumeLogs,
} from "./execution-log-store.js";

import {
  one,
} from "../../infrastructure/persistence/database.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;

afterEach(async () => {
  resetLogMemory();
  await current?.dispose();
  current = undefined;
});

async function storedCount(
  executionId: string,
): Promise<number> {
  return (await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM execution_logs WHERE execution_id = ?", executionId))?.n ?? 0;
}

test("entries get increasing seq, a timestamp and are readable at once", async () => {
  current = await useTempDatabase();

  const t0 = Date.UTC(2026, 11, 5, 10, 0, 0);

  appendLogEntries("e1", [{ stream: "system", text: "Queued" }], t0);
  appendLogEntries("e1", [{ stream: "stdout", text: "a" }, { stream: "stderr", text: "b" }], t0 + 10);

  const { entries, hasMore } = await readLogEntries("e1", 0, 100);

  assert.deepEqual(entries, [
    { seq: 1, timestamp: "2026-12-05T10:00:00.000Z", stream: "system", text: "Queued" },
    { seq: 2, timestamp: "2026-12-05T10:00:00.010Z", stream: "stdout", text: "a" },
    { seq: 3, timestamp: "2026-12-05T10:00:00.010Z", stream: "stderr", text: "b" },
  ]);
  assert.equal(hasMore, false);
  assert.deepEqual((await readLogEntries("e1", 3, 100)).entries, []);
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("writes to the database at most once per interval, and output followed by silence too", async () => {
  current = await useTempDatabase();

  appendLogEntries("e2", [{ stream: "stdout", text: "1" }]);
  await pause(300);
  assert.equal(await storedCount("e2"), 1, "the first write does not wait");

  appendLogEntries("e2", [{ stream: "stdout", text: "2" }]);
  appendLogEntries("e2", [{ stream: "stdout", text: "3" }]);
  await pause(300);
  assert.equal(await storedCount("e2"), 1);
  assert.equal((await readLogEntries("e2", 0, 10)).entries.length, 3, "pending entries are readable");

  await pause(LOG_FLUSH_INTERVAL_MS);
  assert.equal(await storedCount("e2"), 3);
});

test("the NUL characters of a test's output are not stored", async () => {
  current = await useTempDatabase();
  appendLogEntries("e3", [{ stream: "stdout", text: "a\0b" }, { stream: "stdout", text: "c" }]);
  await closeLogs("e3");
  assert.deepEqual((await readLogEntries("e3", 0, 10)).entries.map((entry) => entry.text), ["ab", "c"]);
});

test("logs survive a restart and new entries continue the sequence", async () => {
  current = await useTempDatabase();

  appendLogEntries("e4", [{ stream: "stdout", text: "before" }], 0);
  appendLogEntries("e4", [{ stream: "stderr", text: "pending" }], 1);
  await closeLogs("e4");

  resetLogMemory();

  await resumeLogs("e4");
  appendLogEntries("e4", [{ stream: "system", text: "after restart" }]);

  assert.deepEqual(
    (await readLogEntries("e4", 0, 10)).entries.map((entry) => [entry.seq, entry.text]),
    [[1, "before"], [2, "pending"], [3, "after restart"]],
  );
});

test("pages with after and limit", async () => {
  current = await useTempDatabase();

  appendLogEntries("e5", Array.from({ length: 25 }, (_, index) => ({ stream: "stdout" as const, text: `line ${index + 1}` })));
  await closeLogs("e5");

  const first = await readLogEntries("e5", 0, 10);
  assert.deepEqual([first.entries[0]?.seq, first.entries.at(-1)?.seq, first.hasMore], [1, 10, true]);

  const last = await readLogEntries("e5", 20, 10);
  assert.deepEqual([last.entries[0]?.seq, last.entries.at(-1)?.seq, last.hasMore], [21, 25, false]);
});

test("output beyond the limit is dropped after one notice; system entries still fit", async () => {
  current = await useTempDatabase();

  appendLogEntries("e6", Array.from({ length: MAX_LOG_ENTRIES + 50 }, () => ({ stream: "stdout" as const, text: "x" })));
  appendLogEntries("e6", [{ stream: "stdout", text: "ignored" }, { stream: "system", text: "Finished: PASSED" }]);
  await closeLogs("e6");

  assert.equal(await storedCount("e6"), MAX_LOG_ENTRIES + 2);

  const tail = (await readLogEntries("e6", MAX_LOG_ENTRIES, 10)).entries;
  assert.deepEqual(tail.map((entry) => [entry.stream, entry.text]), [
    ["system", LOG_TRUNCATED_MESSAGE],
    ["system", "Finished: PASSED"],
  ]);
});
