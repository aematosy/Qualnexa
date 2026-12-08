import type {
  ExecutionLogEntry,
  ExecutionLogStream,
} from "./model.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

/** Pending log entries reach the disk at most this often. */
export const LOG_FLUSH_INTERVAL_MS = 2000;

/** Process output kept per execution; Qualnexa's own entries always fit. */
export const MAX_LOG_ENTRIES = 200_000;

export const LOG_TRUNCATED_MESSAGE =
  `Log truncated: the process wrote more than ${MAX_LOG_ENTRIES} lines; further output is discarded.`;

export interface NewLogLine {
  stream: ExecutionLogStream;
  text: string;
}

interface LogState {
  nextSeq: number;
  outputEntries: number;
  truncated: boolean;
  pending: ExecutionLogEntry[];
  lastFlushAt: number;
  timer?: NodeJS.Timeout | undefined;
}

const states =
  new Map<string, LogState>();

function stateFor(
  executionId: string,
): LogState {

  let state =
    states.get(executionId);

  if (!state) {
    // First write in this process: continue after what is already stored
    // (for example, after a restart).
    const stored =
      getDatabase()
        .prepare(
          `SELECT
             COALESCE(MAX(seq), 0) AS lastSeq,
             SUM(CASE WHEN stream = 'system' THEN 0 ELSE 1 END) AS outputEntries
           FROM execution_logs WHERE execution_id = ?`,
        )
        .get(executionId) as { lastSeq: number; outputEntries: number | null };

    state = {
      nextSeq: stored.lastSeq + 1,
      outputEntries: stored.outputEntries ?? 0,
      truncated: (stored.outputEntries ?? 0) >= MAX_LOG_ENTRIES,
      pending: [],
      lastFlushAt: 0,
    };

    states.set(
      executionId,
      state,
    );
  }

  return state;
}

function write(
  executionId: string,
  state: LogState,
  now: number,
): void {

  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }

  state.lastFlushAt = now;

  if (state.pending.length === 0) {
    return;
  }

  const db =
    getDatabase();

  const insert =
    db.prepare(
      "INSERT INTO execution_logs (execution_id, seq, timestamp, stream, text) VALUES (?, ?, ?, ?, ?)",
    );

  db.exec("BEGIN");

  try {
    for (const entry of state.pending) {
      insert.run(executionId, entry.seq, entry.timestamp, entry.stream, entry.text);
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  state.pending = [];
}

/**
 * Appends lines to an execution's log. They are readable at once and
 * reach the disk at most every LOG_FLUSH_INTERVAL_MS (a trailing write
 * covers output followed by silence). Process output beyond
 * MAX_LOG_ENTRIES is dropped after a single `system` notice.
 */
export function appendLogEntries(
  executionId: string,
  lines: NewLogLine[],
  now: number = Date.now(),
): void {

  if (lines.length === 0) {
    return;
  }

  const state =
    stateFor(executionId);

  const timestamp =
    new Date(now).toISOString();

  const add = (stream: ExecutionLogStream, text: string) => {
    state.pending.push({
      seq: state.nextSeq,
      timestamp,
      stream,
      text,
    });

    state.nextSeq += 1;
  };

  for (const line of lines) {
    if (line.stream !== "system") {
      if (state.truncated) {
        continue;
      }

      if (state.outputEntries >= MAX_LOG_ENTRIES) {
        state.truncated = true;
        add("system", LOG_TRUNCATED_MESSAGE);
        continue;
      }

      state.outputEntries += 1;
    }

    add(line.stream, line.text);
  }

  const elapsed =
    now - state.lastFlushAt;

  if (elapsed >= LOG_FLUSH_INTERVAL_MS) {
    write(executionId, state, now);
    return;
  }

  if (!state.timer) {
    state.timer =
      setTimeout(
        () => {
          state.timer = undefined;
          write(executionId, state, Date.now());
        },
        LOG_FLUSH_INTERVAL_MS - elapsed,
      );

    // Never keep the process alive just to flush logs.
    state.timer.unref();
  }
}

/** Writes pending entries now. Call it on every execution state change. */
export function flushLogs(
  executionId: string,
): void {

  const state =
    states.get(executionId);

  if (state) {
    write(executionId, state, Date.now());
  }
}

/** Flushes and releases the in-memory state of a finished execution. */
export function closeLogs(
  executionId: string,
): void {

  flushLogs(executionId);
  states.delete(executionId);
}

/**
 * Entries with seq greater than `after`, in order, at most `limit`,
 * including those not yet written to disk.
 */
export function readLogEntries(
  executionId: string,
  after: number,
  limit: number,
): {
  entries: ExecutionLogEntry[];
  hasMore: boolean;
} {

  const stored =
    getDatabase()
      .prepare(
        `SELECT seq, timestamp, stream, text FROM execution_logs
         WHERE execution_id = ? AND seq > ?
         ORDER BY seq LIMIT ?`,
      )
      .all(executionId, after, limit + 1)
      .map((row) => ({ ...(row as unknown as ExecutionLogEntry) }));

  const pending =
    (states.get(executionId)?.pending ?? [])
      .filter((entry) => entry.seq > after);

  const all =
    [...stored, ...pending];

  return {
    entries: all.slice(0, limit),
    hasMore: all.length > limit,
  };
}

/** The last `count` entries of an execution's log, oldest first. */
export function readLastLogEntries(
  executionId: string,
  count: number,
): ExecutionLogEntry[] {

  const stored =
    (getDatabase()
      .prepare(
        `SELECT seq, timestamp, stream, text FROM execution_logs
         WHERE execution_id = ?
         ORDER BY seq DESC LIMIT ?`,
      )
      .all(executionId, count) as unknown as ExecutionLogEntry[])
      .map((row) => ({ ...row }))
      .reverse();

  const pending =
    states.get(executionId)?.pending ?? [];

  return [...stored, ...pending].slice(-count);
}

/** Test helper: forget in-memory state, as a backend restart would. */
export function resetLogMemory(): void {

  for (const state of states.values()) {
    if (state.timer) {
      clearTimeout(state.timer);
    }
  }

  states.clear();
}
