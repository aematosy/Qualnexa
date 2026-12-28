// Same ordering for text everywhere, whatever the locale of the server.
const T = `TEXT COLLATE "C"`;

/** With an owner of their own; the rest (logs, preferences, keys of CI) belongs to a project, an execution or an account. */
const OWNED_TABLES = [
  "projects", "executions", "runners", "ai_analyses", "ai_conversations", "settings",
  "notification_channels", "notification_rules", "notification_deliveries", "users",
];

/**
 * Ordered schema migrations. Index + 1 is the version recorded in
 * `schema_migrations`; never edit an applied migration, append a new one.
 *
 * Domain objects are stored as JSON text in `manifest` / `data` columns; only
 * the fields needed to query (identity, ownership, status, dates) get their
 * own columns. Dates are ISO 8601 text in UTC.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE projects (
    id ${T} PRIMARY KEY,
    location ${T} NOT NULL UNIQUE,
    manifest TEXT NOT NULL,
    created_at ${T} NOT NULL,
    updated_at ${T} NOT NULL,
    position BIGINT GENERATED ALWAYS AS IDENTITY
  );

  CREATE TABLE execution_preferences (
    project_id ${T} PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at ${T} NOT NULL
  );

  CREATE TABLE executions (
    id ${T} PRIMARY KEY,
    project_id ${T} NOT NULL,
    status ${T} NOT NULL,
    trigger ${T} NOT NULL,
    created_at ${T} NOT NULL,
    started_at ${T},
    finished_at ${T},
    data TEXT NOT NULL,
    branch ${T},
    commit_sha ${T},
    environment ${T},
    external_id ${T}
  );
  CREATE INDEX executions_by_project ON executions (project_id, created_at);
  CREATE INDEX executions_by_time ON executions (created_at, id);
  CREATE UNIQUE INDEX executions_by_external_id ON executions (project_id, external_id) WHERE external_id IS NOT NULL;

  CREATE TABLE execution_logs (
    execution_id ${T} NOT NULL,
    seq INTEGER NOT NULL,
    timestamp ${T} NOT NULL,
    stream ${T} NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (execution_id, seq)
  );

  CREATE TABLE ai_analyses (
    id ${T} PRIMARY KEY,
    kind ${T} NOT NULL,
    subject ${T} NOT NULL,
    status ${T} NOT NULL,
    created_at ${T} NOT NULL,
    finished_at ${T},
    data TEXT NOT NULL
  );
  CREATE INDEX ai_analyses_by_subject ON ai_analyses (kind, subject, created_at);

  CREATE TABLE ai_conversations (
    id ${T} PRIMARY KEY,
    status ${T} NOT NULL,
    created_at ${T} NOT NULL,
    updated_at ${T} NOT NULL,
    data TEXT NOT NULL
  );

  CREATE TABLE ingest_tokens (
    id ${T} PRIMARY KEY,
    project_id ${T} NOT NULL,
    name TEXT NOT NULL,
    prefix ${T} NOT NULL UNIQUE,
    hash TEXT NOT NULL,
    created_at ${T} NOT NULL,
    last_used_at ${T},
    revoked_at ${T}
  );
  CREATE INDEX ingest_tokens_by_project ON ingest_tokens (project_id);

  CREATE TABLE users (
    id ${T} PRIMARY KEY,
    email ${T} NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT,
    role ${T} NOT NULL,
    status ${T} NOT NULL,
    email_verified_at ${T},
    created_at ${T} NOT NULL,
    last_login_at ${T}
  );

  CREATE TABLE user_identities (
    provider ${T} NOT NULL,
    subject ${T} NOT NULL,
    user_id ${T} NOT NULL,
    email ${T} NOT NULL,
    created_at ${T} NOT NULL,
    PRIMARY KEY (provider, subject)
  );
  CREATE INDEX user_identities_by_user ON user_identities (user_id);

  CREATE TABLE sessions (
    token_hash ${T} PRIMARY KEY,
    user_id ${T} NOT NULL,
    created_at ${T} NOT NULL,
    last_seen_at ${T} NOT NULL,
    expires_at ${T} NOT NULL,
    user_agent TEXT
  );
  CREATE INDEX sessions_by_user ON sessions (user_id);

  CREATE TABLE auth_tokens (
    id ${T} PRIMARY KEY,
    token_hash ${T} NOT NULL UNIQUE,
    kind ${T} NOT NULL,
    email ${T} NOT NULL,
    user_id ${T},
    role ${T},
    invited_by ${T},
    created_at ${T} NOT NULL,
    expires_at ${T} NOT NULL,
    used_at ${T},
    cancelled_at ${T}
  );
  CREATE INDEX auth_tokens_by_email ON auth_tokens (kind, email);

  CREATE TABLE settings (
    key ${T} PRIMARY KEY,
    value TEXT NOT NULL,
    secret INTEGER NOT NULL,
    updated_at ${T} NOT NULL,
    updated_by TEXT
  );

  CREATE TABLE notification_channels (
    id ${T} PRIMARY KEY,
    type ${T} NOT NULL,
    name TEXT NOT NULL,
    config TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    created_at ${T} NOT NULL,
    updated_at ${T} NOT NULL,
    created_by TEXT
  );

  CREATE TABLE notification_rules (
    id ${T} PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    events TEXT NOT NULL,
    filters TEXT NOT NULL,
    pass_rate_threshold DOUBLE PRECISION,
    channel_ids TEXT NOT NULL,
    include_ai INTEGER NOT NULL,
    created_at ${T} NOT NULL,
    updated_at ${T} NOT NULL,
    created_by TEXT
  );

  CREATE TABLE notification_deliveries (
    id ${T} PRIMARY KEY,
    rule_id ${T},
    channel_id ${T} NOT NULL,
    event ${T} NOT NULL,
    kind ${T} NOT NULL,
    project_id ${T},
    execution_id ${T},
    dedup_key ${T},
    status ${T} NOT NULL,
    attempts INTEGER NOT NULL,
    error TEXT,
    summary TEXT NOT NULL,
    created_at ${T} NOT NULL,
    sent_at ${T},
    position BIGINT GENERATED ALWAYS AS IDENTITY
  );
  CREATE INDEX notification_deliveries_by_dedup ON notification_deliveries (dedup_key, created_at);
  CREATE INDEX notification_deliveries_by_time ON notification_deliveries (created_at);
  `,
  // Logs of finished executions live in the file storage; old files and logs may be deleted.
  `
  ALTER TABLE executions ADD COLUMN log_location ${T};
  ALTER TABLE executions ADD COLUMN files_expired_at ${T};
  `,
  // Computers that run the tests of a published Qualnexa.
  `
  CREATE TABLE runners (
    id ${T} PRIMARY KEY,
    name TEXT NOT NULL,
    platform ${T} NOT NULL,
    prefix ${T} NOT NULL UNIQUE,
    hash ${T} NOT NULL,
    members_can_run INTEGER NOT NULL,
    created_at ${T} NOT NULL,
    created_by TEXT NOT NULL,
    revoked_at ${T}
  );
  `,
  // The execution without its tests, for lists. Older ones get it when they are first listed.
  `
  ALTER TABLE executions ADD COLUMN summary TEXT;
  `,
  // Computers connected by their Agent: which one it is, and what it had the last time.
  `
  ALTER TABLE runners ADD COLUMN device_id ${T};
  ALTER TABLE runners ADD COLUMN arch ${T};
  ALTER TABLE runners ADD COLUMN agent_version ${T};
  ALTER TABLE runners ADD COLUMN engine_version ${T};
  ALTER TABLE runners ADD COLUMN last_seen_at ${T};
  CREATE UNIQUE INDEX runners_by_device ON runners (device_id);
  `,
  // AI apps (Claude, Codex, VS Code…) that read this Qualnexa in the name of a person.
  `
  CREATE TABLE app_connections (
    id ${T} PRIMARY KEY,
    user_id ${T} NOT NULL,
    client_id ${T} NOT NULL,
    client_name TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    challenge ${T},
    code_expires_at ${T} NOT NULL,
    generation INTEGER NOT NULL,
    renewed_at ${T},
    expires_at ${T},
    created_at ${T} NOT NULL,
    last_used_at ${T}
  );
  CREATE INDEX app_connections_by_user ON app_connections (user_id);
  `,
  // Private spaces: everything that there was, and its accounts, stay together in the initial one.
  `
  ${OWNED_TABLES.map((table) => `
  ALTER TABLE ${table} ADD COLUMN workspace_id ${T} NOT NULL DEFAULT 'initial';
  ALTER TABLE ${table} ALTER COLUMN workspace_id DROP DEFAULT;`).join("")}
  ALTER TABLE projects DROP CONSTRAINT projects_location_key;
  CREATE UNIQUE INDEX projects_by_location ON projects (workspace_id, location);
  CREATE INDEX executions_by_workspace ON executions (workspace_id, created_at, id);
  ALTER TABLE settings DROP CONSTRAINT settings_pkey;
  ALTER TABLE settings ADD PRIMARY KEY (workspace_id, key);
  DROP INDEX runners_by_device;
  CREATE UNIQUE INDEX runners_by_device ON runners (workspace_id, device_id);
  CREATE UNIQUE INDEX runners_connected_once ON runners (device_id) WHERE revoked_at IS NULL;
  CREATE INDEX users_by_workspace ON users (workspace_id);
  ALTER TABLE users ADD COLUMN instance_admin INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE auth_tokens ADD COLUMN workspace_id ${T};
  ALTER TABLE auth_tokens ADD COLUMN shares INTEGER NOT NULL DEFAULT 0;
  UPDATE auth_tokens SET workspace_id = 'initial', shares = 1 WHERE kind = 'INVITE';
  `,
  // How much the files of an execution take, for the limits of each space. Earlier ones get it when it is first asked.
  `
  ALTER TABLE executions ADD COLUMN files_bytes BIGINT;
  `,
  // Who entered, what changed and what was refused. Without a space when nobody knows whose it is.
  `
  CREATE TABLE security_events (
    id ${T} PRIMARY KEY,
    created_at ${T} NOT NULL,
    kind ${T} NOT NULL,
    workspace_id ${T},
    user_id ${T},
    detail TEXT
  );
  CREATE INDEX security_events_by_workspace ON security_events (workspace_id, created_at, id);
  CREATE INDEX security_events_by_kind ON security_events (kind, created_at, id);
  `,
  // What each AI app may read, and what it did. The apps that were connected keep the basic permission, without the code of the tests.
  `
  ALTER TABLE app_connections ADD COLUMN scopes TEXT NOT NULL DEFAULT 'mcp:projects:read mcp:runs:read mcp:reports:read mcp:artifacts:read';
  ALTER TABLE security_events ADD COLUMN client TEXT;
  ALTER TABLE security_events ADD COLUMN operation ${T};
  ALTER TABLE security_events ADD COLUMN target TEXT;
  ALTER TABLE security_events ADD COLUMN scope ${T};
  ALTER TABLE security_events ADD COLUMN outcome ${T};
  ALTER TABLE security_events ADD COLUMN protocol ${T};
  ALTER TABLE security_events ADD COLUMN latency_ms INTEGER;
  ALTER TABLE security_events ADD COLUMN request_id ${T};
  `,
  // One connection for each app and person, however many times it signs in, and what the person decided about it.
  `
  CREATE TABLE app_grants (
    id ${T} PRIMARY KEY,
    user_id ${T} NOT NULL,
    identity TEXT NOT NULL,
    registration ${T} NOT NULL,
    client_name TEXT NOT NULL,
    client_host TEXT,
    redirect_uri TEXT NOT NULL,
    scopes TEXT NOT NULL,
    created_at ${T} NOT NULL,
    connected_at ${T} NOT NULL,
    last_used_at ${T},
    revoked_at ${T}
  );
  CREATE UNIQUE INDEX app_grants_by_app ON app_grants (user_id, identity);
  CREATE TABLE app_consents (
    id ${T} PRIMARY KEY,
    grant_id ${T} NOT NULL,
    at ${T} NOT NULL,
    action ${T} NOT NULL,
    scopes TEXT NOT NULL
  );
  CREATE INDEX app_consents_by_grant ON app_consents (grant_id, at);
  ALTER TABLE app_connections ADD COLUMN grant_id ${T};
  WITH named AS (
    SELECT *, 'dcr:' || client_name || '|' || regexp_replace(redirect_uri, '^(http://(localhost|127[.]0[.]0[.]1|[[]::1[]])):[0-9]+', '\\1') AS identity FROM app_connections
  )
  INSERT INTO app_grants (id, user_id, identity, registration, client_name, redirect_uri, scopes, created_at, connected_at, last_used_at)
  SELECT min(id), user_id, identity, 'DCR', min(client_name), max(redirect_uri), string_agg(DISTINCT scopes, ' '), min(created_at), max(created_at), max(last_used_at) FROM named GROUP BY user_id, identity;
  UPDATE app_connections SET grant_id = app_grants.id FROM app_grants
  WHERE app_grants.user_id = app_connections.user_id
    AND app_grants.identity = 'dcr:' || app_connections.client_name || '|' || regexp_replace(app_connections.redirect_uri, '^(http://(localhost|127[.]0[.]0[.]1|[[]::1[]])):[0-9]+', '\\1');
  INSERT INTO app_consents (id, grant_id, at, action, scopes) SELECT id, id, connected_at, 'CONNECTED', scopes FROM app_grants;
  CREATE INDEX app_connections_by_grant ON app_connections (grant_id);
  `,
];
