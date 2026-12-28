import {
  closeDatabase,
  openDatabase,
  run,
} from "../infrastructure/persistence/database.js";

import {
  forgetSettings,
} from "../core/settings/settings-store.js";

let ready: Promise<void> | undefined;

/**
 * An empty database for a test: PostgreSQL in memory, or the server of
 * TEST_DATABASE_URL in a schema of its own. It is created once per test file
 * and emptied each time, because creating one takes about a second.
 */
export async function useTempDatabase(): Promise<{ dispose: () => Promise<void> }> {
  ready ??= open();
  await ready;
  await empty();
  return { dispose: empty };
}

async function open(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;

  if (!url) {
    await openDatabase({ memory: true });
    return;
  }

  const { default: pg } = await import("pg");
  const schema = `test_${process.pid}_${Date.now()}`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.end();
  await openDatabase({ url, schema });
}

async function empty(): Promise<void> {
  await run(`TRUNCATE projects, execution_preferences, executions, execution_logs, ai_analyses, ai_conversations,
    ingest_tokens, users, user_identities, sessions, auth_tokens, settings,
    notification_channels, notification_rules, notification_deliveries, runners, security_events, app_connections, app_grants, app_consents RESTART IDENTITY`);
  forgetSettings();
}

/** For tests that open databases themselves. */
export async function closeTempDatabase(): Promise<void> {
  ready = undefined;
  await closeDatabase();
}
