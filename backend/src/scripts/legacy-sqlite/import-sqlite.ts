import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { all, one, run, transaction, type SqlValue } from "../../infrastructure/persistence/database.js";
import { INITIAL_WORKSPACE } from "../../core/workspaces/workspace.js";
import { currentSchemaVersion, LEGACY_SCHEMA_VERSION, migrate } from "./schema.js";

/** Every table with its columns, in the order rows are read. */
const TABLES: Record<string, { columns: string[]; order?: string }> = {
  projects: { columns: ["id", "location", "manifest", "created_at", "updated_at"] },
  execution_preferences: { columns: ["project_id", "data", "updated_at"] },
  executions: { columns: ["id", "project_id", "status", "trigger", "created_at", "started_at", "finished_at", "data", "branch", "commit_sha", "environment", "external_id"] },
  execution_logs: { columns: ["execution_id", "seq", "timestamp", "stream", "text"], order: "execution_id, seq" },
  ai_analyses: { columns: ["id", "kind", "subject", "status", "created_at", "finished_at", "data"] },
  ai_conversations: { columns: ["id", "status", "created_at", "updated_at", "data"] },
  ingest_tokens: { columns: ["id", "project_id", "name", "prefix", "hash", "created_at", "last_used_at", "revoked_at"] },
  users: { columns: ["id", "email", "name", "password_hash", "role", "status", "email_verified_at", "created_at", "last_login_at"] },
  user_identities: { columns: ["provider", "subject", "user_id", "email", "created_at"] },
  sessions: { columns: ["token_hash", "user_id", "created_at", "last_seen_at", "expires_at", "user_agent"] },
  auth_tokens: { columns: ["id", "token_hash", "kind", "email", "user_id", "role", "invited_by", "created_at", "expires_at", "used_at", "cancelled_at"] },
  settings: { columns: ["key", "value", "secret", "updated_at", "updated_by"] },
  notification_channels: { columns: ["id", "type", "name", "config", "enabled", "created_at", "updated_at", "created_by"] },
  notification_rules: { columns: ["id", "name", "enabled", "events", "filters", "pass_rate_threshold", "channel_ids", "include_ai", "created_at", "updated_at", "created_by"] },
  notification_deliveries: { columns: ["id", "rule_id", "channel_id", "event", "kind", "project_id", "execution_id", "dedup_key", "status", "attempts", "error", "summary", "created_at", "sent_at"] },
};

/** What the earlier version did not have: everything goes together to the initial space. */
const ADDED: Record<string, Record<string, SqlValue>> = {
  ...Object.fromEntries(["projects", "executions", "ai_analyses", "ai_conversations", "users", "settings", "notification_channels", "notification_rules", "notification_deliveries"]
    .map((table) => [table, { workspace_id: INITIAL_WORKSPACE }])),
  auth_tokens: { workspace_id: INITIAL_WORKSPACE, shares: 1 },
};

const BATCH = 500;

/**
 * Copies an old `qualnexa.db` into the open database, which must be empty:
 * everything or nothing. Works on a copy, so the file is never modified.
 * Returns the rows copied per table.
 */
export async function importSqlite(file: string): Promise<Record<string, number>> {
  if (!existsSync(file)) throw new Error(`${file} does not exist.`);

  const workspace = mkdtempSync(join(tmpdir(), "qualnexa-import-"));
  const copy = join(workspace, "qualnexa.db");
  let source: DatabaseSync | undefined;

  try {
    copyFileSync(file, copy);
    if (existsSync(`${file}-journal`)) copyFileSync(`${file}-journal`, `${copy}-journal`);

    const db = new DatabaseSync(copy);
    source = db;
    const check = db.prepare("PRAGMA integrity_check").get() as { integrity_check?: string } | undefined;
    if (check?.integrity_check !== "ok") throw new Error(`${file} is damaged: ${check?.integrity_check ?? "it cannot be checked"}.`);

    const version = currentSchemaVersion(db);
    if (version === 0 || version > LEGACY_SCHEMA_VERSION) throw new Error(`${file} is not a Qualnexa database this version can read (schema ${version}).`);
    migrate(db);

    return await transaction(async () => {
      for (const table of Object.keys(TABLES)) {
        if (await one(`SELECT 1 FROM ${table} LIMIT 1`)) throw new Error("The destination already has data; nothing was imported.");
      }

      const copied: Record<string, number> = {};

      for (const [table, { columns, order }] of Object.entries(TABLES)) {
        const insert = async (rows: SqlValue[][]) => {
          const added = ADDED[table] ?? {};
          const all = [...columns, ...Object.keys(added)];
          const row = `(${all.map(() => "?").join(", ")})`;
          await run(`INSERT INTO ${table} (${all.join(", ")}) VALUES ${rows.map(() => row).join(", ")}`, ...rows.flatMap((values) => [...values, ...Object.values(added)]));
        };

        let batch: SqlValue[][] = [];
        for (const row of db.prepare(`SELECT ${columns.join(", ")} FROM ${table} ORDER BY ${order ?? "rowid"}`).iterate() as Iterable<Record<string, SqlValue>>) {
          // Executions stored before the column existed keep it only in their JSON.
          if (table === "executions" && row.environment === null) row.environment = (JSON.parse(String(row.data)) as { environment?: string }).environment ?? null;
          batch.push(columns.map((column) => row[column] ?? null));
          if (batch.length === BATCH) {
            await insert(batch);
            batch = [];
          }
        }
        if (batch.length > 0) await insert(batch);

        const expected = (db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get() as { total: number }).total;
        const stored = (await all<{ total: number }>(`SELECT COUNT(*)::int AS total FROM ${table}`))[0]?.total ?? 0;
        if (stored !== expected) throw new Error(`Only ${stored} of ${expected} rows of ${table} could be copied.`);
        copied[table] = stored;
      }

      return copied;
    });
  } finally {
    source?.close();
    rmSync(workspace, { recursive: true, force: true });
  }
}
