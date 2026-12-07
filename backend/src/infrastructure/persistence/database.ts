import {
  mkdirSync,
} from "node:fs";

import {
  dirname,
} from "node:path";

import {
  DatabaseSync,
} from "node:sqlite";

import {
  migrateToExecutionLogs,
} from "./migration-v2-execution-logs.js";

type Migration =
  | string
  | ((db: DatabaseSync) => void);

/**
 * Ordered schema migrations. Index + 1 is the schema version stored in
 * PRAGMA user_version; never edit an applied migration, append a new one.
 *
 * Domain objects are stored as JSON in `manifest` / `data` columns; only
 * the fields needed to query (identity, ownership, status, dates) get
 * their own columns.
 */
const MIGRATIONS: Migration[] = [
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    location TEXT NOT NULL UNIQUE,
    manifest TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE execution_preferences (
    project_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE executions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    status TEXT NOT NULL,
    trigger TEXT NOT NULL,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    data TEXT NOT NULL
  );

  CREATE INDEX executions_by_project
    ON executions (project_id, created_at);
  `,

  migrateToExecutionLogs,

  // 3: AI analyses (triage, flaky, briefing) and assistant conversations.
  `
  CREATE TABLE ai_analyses (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    data TEXT NOT NULL
  );

  CREATE INDEX ai_analyses_by_subject
    ON ai_analyses (kind, subject, created_at);

  CREATE TABLE ai_conversations (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    data TEXT NOT NULL
  );
  `,

  // 4: results published from CI pipelines (tokens, origin columns, idempotency).
  `
  CREATE TABLE ingest_tokens (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL UNIQUE,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at TEXT
  );

  CREATE INDEX ingest_tokens_by_project ON ingest_tokens (project_id);

  ALTER TABLE executions ADD COLUMN branch TEXT;
  ALTER TABLE executions ADD COLUMN commit_sha TEXT;
  ALTER TABLE executions ADD COLUMN environment TEXT;
  ALTER TABLE executions ADD COLUMN external_id TEXT;

  CREATE UNIQUE INDEX executions_by_external_id
    ON executions (project_id, external_id)
    WHERE external_id IS NOT NULL;
  `,

  // 5: team accounts (users, identities, sessions, one-time tokens) and
  // instance settings editable from the UI (secrets encrypted).
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT,
    role TEXT NOT NULL,
    status TEXT NOT NULL,
    email_verified_at TEXT,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE user_identities (
    provider TEXT NOT NULL,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (provider, subject)
  );

  CREATE INDEX user_identities_by_user ON user_identities (user_id);

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    user_agent TEXT
  );

  CREATE INDEX sessions_by_user ON sessions (user_id);

  CREATE TABLE auth_tokens (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    email TEXT NOT NULL,
    user_id TEXT,
    role TEXT,
    invited_by TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    cancelled_at TEXT
  );

  CREATE INDEX auth_tokens_by_email ON auth_tokens (kind, email);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    secret INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );
  `,
  // 6: notifications (channels with encrypted webhooks, rules, deliveries).
  `
  CREATE TABLE notification_channels (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    config TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT
  );

  CREATE TABLE notification_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    events TEXT NOT NULL,
    filters TEXT NOT NULL,
    pass_rate_threshold REAL,
    channel_ids TEXT NOT NULL,
    include_ai INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT
  );

  CREATE TABLE notification_deliveries (
    id TEXT PRIMARY KEY,
    rule_id TEXT,
    channel_id TEXT NOT NULL,
    event TEXT NOT NULL,
    kind TEXT NOT NULL,
    project_id TEXT,
    execution_id TEXT,
    dedup_key TEXT,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    error TEXT,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sent_at TEXT
  );

  CREATE INDEX notification_deliveries_by_dedup ON notification_deliveries (dedup_key, created_at);
  CREATE INDEX notification_deliveries_by_time ON notification_deliveries (created_at);
  `,
];

let database: DatabaseSync | undefined;

function currentSchemaVersion(
  db: DatabaseSync,
): number {

  const row =
    db.prepare(
      "PRAGMA user_version",
    ).get() as { user_version: number } | undefined;

  return row?.user_version ?? 0;
}

/**
 * Applies pending migrations, each in its own transaction, up to
 * `targetVersion` (all of them by default; tests use a lower target).
 */
export function migrate(
  db: DatabaseSync,
  targetVersion: number = MIGRATIONS.length,
): void {

  for (
    let version = currentSchemaVersion(db);
    version < targetVersion;
    version += 1
  ) {
    const migration =
      MIGRATIONS[version] as Migration;

    db.exec("BEGIN");

    try {
      if (typeof migration === "string") {
        db.exec(migration);
      } else {
        migration(db);
      }

      db.exec(
        `PRAGMA user_version = ${version + 1}`,
      );

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

/**
 * Opens (creating if needed) the database at `path`, applies pending
 * migrations and makes it the active database for the stores.
 * Throws if the file cannot be created or opened.
 */
export function openDatabase(
  path: string,
): DatabaseSync {

  closeDatabase();

  mkdirSync(
    dirname(path),
    {
      recursive: true,
    },
  );

  const db =
    new DatabaseSync(path);

  // Rollback journal instead of WAL: WAL relies on shared memory, which is
  // unreliable on non-APFS volumes such as the exFAT disk used in development.
  db.exec("PRAGMA journal_mode = DELETE");

  migrate(db);

  database = db;

  return db;
}

export function getDatabase(): DatabaseSync {

  if (!database) {
    throw new Error(
      "Database is not open. Call openDatabase() during startup.",
    );
  }

  return database;
}

export function closeDatabase(): void {

  database?.close();
  database = undefined;
}

export function schemaVersion(): number {
  return currentSchemaVersion(
    getDatabase(),
  );
}
