import type {
  ExecutionLogEntry,
  ExecutionLogStream,
} from "./model.js";

import {
  all,
  one,
  run,
} from "../../infrastructure/persistence/database.js";

import {
  forgetArchivedLogs,
  logLocation,
  readArchivedLog,
} from "./execution-log-archive.js";

/** Pending log entries reach the database at most this often. */
export const LOG_FLUSH_INTERVAL_MS = 2000;

/** Process output kept per execution; Qualnexa's own entries always fit. */
export const MAX_LOG_ENTRIES = 200_000;

export const LOG_TRUNCATED_MESSAGE =
  `Log truncated: the process wrote more than ${MAX_LOG_ENTRIES} lines; further output is discarded.`;

/** Entries sent in one statement. */
const BATCH_SIZE = 2000;

export interface NewLogLine {
  stream: ExecutionLogStream;
  text: string;
}

interface LogState {
  nextSeq: number;
  outputEntries: number;
  outputSize: number;
  truncated: boolean;
  /** Not confirmed by the database yet, in order. */
  pending: ExecutionLogEntry[];
  lastFlushAt: number;
  timer?: NodeJS.Timeout | undefined;
  /** The write in progress: writes of an execution never overlap. */
  writing?: Promise<void> | undefined;
}

const states =
  new Map<string, LogState>();

function stateFor(
  executionId: string,
): LogState {

  let state =
    states.get(executionId);

  if (!state) {
    state = {
      nextSeq: 1,
      outputEntries: 0,
      outputSize: 0,
      truncated: false,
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

/**
 * Prepares the log of an execution stored by another backend process, so
 * new entries continue after it. New executions do not need it.
 */
export async function resumeLogs(
  executionId: string,
): Promise<void> {

  if (states.has(executionId)) {
    return;
  }

  const stored =
    await one<{ last_seq: number; output_entries: number; output_size: number }>(
      `SELECT
         COALESCE(MAX(seq), 0)::int AS last_seq,
         COUNT(*) FILTER (WHERE stream <> 'system')::int AS output_entries,
         COALESCE(SUM(LENGTH(text)) FILTER (WHERE stream <> 'system'), 0)::float8 AS output_size
       FROM execution_logs WHERE execution_id = ?`,
      executionId,
    );

  const state =
    stateFor(executionId);

  state.nextSeq = (stored?.last_seq ?? 0) + 1;
  state.outputEntries = stored?.output_entries ?? 0;
  state.outputSize = stored?.output_size ?? 0;
  state.truncated = state.outputEntries >= MAX_LOG_ENTRIES;
}

async function writePending(
  executionId: string,
  state: LogState,
): Promise<void> {

  while (state.pending.length > 0) {
    const batch =
      state.pending.slice(0, BATCH_SIZE);

    // A batch may be sent again when the connection was lost before the
    // confirmation arrived: rows already stored are left alone.
    await run(
      `INSERT INTO execution_logs (execution_id, seq, timestamp, stream, text)
       SELECT ?, * FROM unnest(?::int[], ?::text[], ?::text[], ?::text[])
       ON CONFLICT (execution_id, seq) DO NOTHING`,
      executionId,
      batch.map((entry) => entry.seq),
      batch.map((entry) => entry.timestamp),
      batch.map((entry) => entry.stream),
      batch.map((entry) => entry.text),
    );

    state.pending =
      state.pending.slice(batch.length);
  }
}

function write(
  executionId: string,
  state: LogState,
  now: number,
): Promise<void> {

  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }

  state.lastFlushAt = now;

  const writing =
    (state.writing ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => writePending(executionId, state));

  state.writing = writing;

  return writing;
}

/** Writes later. On failure the entries stay pending and are tried again. */
function schedule(
  executionId: string,
  state: LogState,
  delay: number,
): void {

  if (state.timer) {
    return;
  }

  state.timer =
    setTimeout(
      () => {
        state.timer = undefined;
        write(executionId, state, Date.now()).catch(() => {
          schedule(executionId, state, LOG_FLUSH_INTERVAL_MS);
        });
      },
      delay,
    );

  // Never keep the process alive just to flush logs.
  state.timer.unref();
}

/**
 * Appends lines to an execution's log. They are readable at once and
 * reach the database at most every LOG_FLUSH_INTERVAL_MS (a trailing write
 * covers output followed by silence). Process output beyond
 * MAX_LOG_ENTRIES, or `maxSize` characters, is dropped after a single
 * `system` notice.
 */
export function appendLogEntries(
  executionId: string,
  lines: NewLogLine[],
  now: number = Date.now(),
  maxSize = Number.POSITIVE_INFINITY,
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

      if (state.outputSize + line.text.length > maxSize) {
        state.truncated = true;
        add("system", "Log truncated: it reached the size that your space keeps of each run; further output is discarded.");
        continue;
      }

      state.outputEntries += 1;
      state.outputSize += line.text.length;
    }

    add(line.stream, line.text);
  }

  schedule(
    executionId,
    state,
    Math.max(0, LOG_FLUSH_INTERVAL_MS - (now - state.lastFlushAt)),
  );
}

/** Writes pending entries now. Call it on every execution state change. */
export async function flushLogs(
  executionId: string,
): Promise<void> {

  const state =
    states.get(executionId);

  if (state) {
    await write(executionId, state, Date.now());
  }
}

/** Flushes and releases the in-memory state of a finished execution. */
export async function closeLogs(
  executionId: string,
): Promise<void> {

  await flushLogs(executionId);

  const state =
    states.get(executionId);

  if (state?.timer) {
    clearTimeout(state.timer);
  }

  states.delete(executionId);
}

/** Forgets the pending entries of an execution that could not be created. */
export function discardLogs(
  executionId: string,
): void {
  clearTimeout(states.get(executionId)?.timer);
  states.delete(executionId);
}

/** Writes every pending entry (before the backend stops). */
export async function flushAllLogs(): Promise<void> {
  await Promise.allSettled([...states.keys()].map((id) => flushLogs(id)));
}

/** Stored entries plus the ones that were still pending before reading them. */
function merge(
  stored: ExecutionLogEntry[],
  pending: ExecutionLogEntry[],
): ExecutionLogEntry[] {
  const known = new Set(stored.map((entry) => entry.seq));
  return [...stored, ...pending.filter((entry) => !known.has(entry.seq))].sort((a, b) => a.seq - b.seq);
}

/**
 * Entries with seq greater than `after`, in order, at most `limit`,
 * including those not yet written to the database.
 */
export async function readLogEntries(
  executionId: string,
  after: number,
  limit: number,
): Promise<{
  entries: ExecutionLogEntry[];
  hasMore: boolean;
  /** The log was deleted for its age. */
  expired?: boolean;
}> {

  // Taken before the query: an entry written meanwhile is in both, never in none.
  const pending =
    (states.get(executionId)?.pending ?? [])
      .filter((entry) => entry.seq > after);

  const stored =
    await all<ExecutionLogEntry>(
      `SELECT seq, timestamp, stream, text FROM execution_logs
       WHERE execution_id = ? AND seq > ?
       ORDER BY seq LIMIT ?`,
      executionId,
      after,
      limit + 1,
    );

  let entries =
    merge(stored, pending);

  if (entries.length === 0) {
    const location =
      await logLocation(executionId);

    if (location === "EXPIRED") {
      return { entries: [], hasMore: false, expired: true };
    }

    if (location === "STORE") {
      entries =
        (await readArchivedLog(executionId))
          .filter((entry) => entry.seq > after);
    }
  }

  return {
    entries: entries.slice(0, limit),
    hasMore: entries.length > limit,
  };
}

/** The last `count` entries of an execution's log, oldest first. */
export async function readLastLogEntries(
  executionId: string,
  count: number,
): Promise<ExecutionLogEntry[]> {

  const pending =
    [...(states.get(executionId)?.pending ?? [])];

  const stored =
    await all<ExecutionLogEntry>(
      `SELECT seq, timestamp, stream, text FROM execution_logs
       WHERE execution_id = ?
       ORDER BY seq DESC LIMIT ?`,
      executionId,
      count,
    );

  const entries =
    merge(stored, pending);

  return entries.length === 0 && await logLocation(executionId) === "STORE"
    ? (await readArchivedLog(executionId)).slice(-count)
    : entries.slice(-count);
}

/** Test helper: forget in-memory state, as a backend restart would. */
export function resetLogMemory(): void {

  for (const state of states.values()) {
    if (state.timer) {
      clearTimeout(state.timer);
    }
  }

  states.clear();
  forgetArchivedLogs();
}
