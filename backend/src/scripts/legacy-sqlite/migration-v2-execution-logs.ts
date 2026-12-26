import type {
  DatabaseSync,
} from "node:sqlite";

import {
  LogLineSplitter,
  type LogLine,
} from "../../core/execution/log-line-splitter.js";

/**
 * Schema v2: execution logs move from `stdout` / `stderr` strings inside
 * each execution's JSON to one row per line in `execution_logs`.
 * Existing logs are converted; their real stdout/stderr interleaving is
 * unknown, so stdout lines come first, then stderr.
 */
export function migrateToExecutionLogs(
  db: DatabaseSync,
): void {

  db.exec(`
    CREATE TABLE execution_logs (
      execution_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      stream TEXT NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (execution_id, seq)
    ) WITHOUT ROWID;
  `);

  const insert =
    db.prepare(
      "INSERT INTO execution_logs (execution_id, seq, timestamp, stream, text) VALUES (?, ?, ?, ?, ?)",
    );

  const update =
    db.prepare(
      "UPDATE executions SET data = ? WHERE id = ?",
    );

  const rows =
    db.prepare(
      "SELECT id, created_at, data FROM executions",
    ).all() as { id: string; created_at: string; data: string }[];

  for (const row of rows) {
    const {
      stdout,
      stderr,
      ...rest
    } = JSON.parse(row.data) as Record<string, unknown> & {
      stdout?: string;
      stderr?: string;
      startedAt?: string;
    };

    const timestamp =
      rest.startedAt ?? row.created_at;

    const lines: LogLine[] = [];

    for (const [stream, text] of [["stdout", stdout], ["stderr", stderr]] as const) {
      if (typeof text === "string" && text.length > 0) {
        const splitter = new LogLineSplitter();
        lines.push(...splitter.push(stream, text), ...splitter.flush());
      }
    }

    lines.forEach((line, index) => {
      insert.run(row.id, index + 1, timestamp, line.stream, line.text);
    });

    update.run(JSON.stringify(rest), row.id);
  }
}
