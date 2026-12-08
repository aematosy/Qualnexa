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
} from "./execution-log-store.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

let current: ReturnType<typeof useTempDatabase> | undefined;

afterEach(() => {
  resetLogMemory();
  current?.dispose();
  current = undefined;
});

function storedCount(
  executionId: string,
): number {
  return (
    getDatabase()
      .prepare("SELECT COUNT(*) AS n FROM execution_logs WHERE execution_id = ?")
      .get(executionId) as { n: number }
  ).n;
}

test("entries get increasing seq, a timestamp and are readable at once", () => {
  current = useTempDatabase();

  const t0 = Date.UTC(2026, 11, 5, 10, 0, 0);

  appendLogEntries("e1", [{ stream: "system", text: "Queued" }], t0);
  appendLogEntries("e1", [{ stream: "stdout", text: "a" }, { stream: "stderr", text: "b" }], t0 + 10);

  const { entries, hasMore } = readLogEntries("e1", 0, 100);

  assert.deepEqual(entries, [
    { seq: 1, timestamp: "2026-12-05T10:00:00.000Z", stream: "system", text: "Queued" },
    { seq: 2, timestamp: "2026-12-05T10:00:00.010Z", stream: "stdout", text: "a" },
    { seq: 3, timestamp: "2026-12-05T10:00:00.010Z", stream: "stderr", text: "b" },
  ]);
  assert.equal(hasMore, false);
  assert.deepEqual(readLogEntries("e1", 3, 100).entries, []);
});

test("writes to disk at most once per interval", () => {
  current = useTempDatabase();

  const t0 = 1_000_000;

  appendLogEntries("e2", [{ stream: "stdout", text: "1" }], t0);
  assert.equal(storedCount("e2"), 1, "first write goes straight to disk");

  appendLogEntries("e2", [{ stream: "stdout", text: "2" }], t0 + 100);
  appendLogEntries("e2", [{ stream: "stdout", text: "3" }], t0 + 200);
  assert.equal(storedCount("e2"), 1);
  assert.equal(readLogEntries("e2", 0, 10).entries.length, 3, "pending entries are readable");

  appendLogEntries("e2", [{ stream: "stdout", text: "4" }], t0 + LOG_FLUSH_INTERVAL_MS);
  assert.equal(storedCount("e2"), 4);
});

test("output followed by silence still reaches the disk", async () => {
  current = useTempDatabase();

  appendLogEntries("e3", [{ stream: "stdout", text: "first" }]);
  appendLogEntries("e3", [{ stream: "stdout", text: "last" }]);
  assert.equal(storedCount("e3"), 1);

  await new Promise((resolve) => setTimeout(resolve, LOG_FLUSH_INTERVAL_MS + 200));

  assert.equal(storedCount("e3"), 2);
});

test("logs survive a restart and new entries continue the sequence", () => {
  current = useTempDatabase();

  appendLogEntries("e4", [{ stream: "stdout", text: "before" }], 0);
  appendLogEntries("e4", [{ stream: "stderr", text: "pending" }], 1);
  closeLogs("e4");

  resetLogMemory();
  current.reopen();

  appendLogEntries("e4", [{ stream: "system", text: "after restart" }]);

  assert.deepEqual(
    readLogEntries("e4", 0, 10).entries.map((entry) => [entry.seq, entry.text]),
    [[1, "before"], [2, "pending"], [3, "after restart"]],
  );
});

test("pages with after and limit", () => {
  current = useTempDatabase();

  appendLogEntries("e5", Array.from({ length: 25 }, (_, index) => ({ stream: "stdout" as const, text: `line ${index + 1}` })));
  closeLogs("e5");

  const first = readLogEntries("e5", 0, 10);
  assert.deepEqual([first.entries[0]?.seq, first.entries.at(-1)?.seq, first.hasMore], [1, 10, true]);

  const last = readLogEntries("e5", 20, 10);
  assert.deepEqual([last.entries[0]?.seq, last.entries.at(-1)?.seq, last.hasMore], [21, 25, false]);
});

test("output beyond the limit is dropped after one notice; system entries still fit", () => {
  current = useTempDatabase();

  appendLogEntries("e6", Array.from({ length: MAX_LOG_ENTRIES + 50 }, () => ({ stream: "stdout" as const, text: "x" })));
  appendLogEntries("e6", [{ stream: "stdout", text: "ignored" }, { stream: "system", text: "Finished: PASSED" }]);
  closeLogs("e6");

  assert.equal(storedCount("e6"), MAX_LOG_ENTRIES + 2);

  const tail = readLogEntries("e6", MAX_LOG_ENTRIES, 10).entries;
  assert.deepEqual(tail.map((entry) => [entry.stream, entry.text]), [
    ["system", LOG_TRUNCATED_MESSAGE],
    ["system", "Finished: PASSED"],
  ]);
});
