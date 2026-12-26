import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import pg from "pg";

import { lockDirectory } from "./directory-lock.js";
import { MIGRATIONS } from "./schema.js";

export type SqlValue = string | number | null | string[] | number[];

interface QueryResult {
  rows: unknown[];
  changes: number;
}

type Execute = (sql: string, params: SqlValue[]) => Promise<QueryResult>;

interface Engine {
  execute: Execute;
  /** Several statements without parameters. */
  script: (sql: string, execute: Execute) => Promise<void>;
  transaction: <T>(work: (execute: Execute) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}

/** Where the data lives: a PostgreSQL server, or PostgreSQL embedded in a directory (or in memory). */
export type DatabaseTarget =
  | { url: string; schema?: string | undefined }
  | { directory: string }
  | { memory: true };

/** The database does not answer. `statusCode` makes the API reply 503. */
export class DatabaseUnavailableError extends Error {
  readonly statusCode = 503;
  readonly code = "database_unavailable";

  constructor(cause?: unknown) {
    super("The database is not available right now. Try again in a moment.", { cause });
  }
}

const NETWORK_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EPIPE", "EHOSTUNREACH", "ENETUNREACH"]);
const NETWORK_MESSAGES = /connection terminated|timeout exceeded when trying to connect|query read timeout|client has encountered a connection error|connection ended|socket disconnected/i;

function isUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof AggregateError && error.errors.some(isUnavailable)) return true;
  const code = (error as { code?: unknown }).code;
  // 08 connection, 57P server stopping or starting, 53300 too many connections.
  if (typeof code === "string" && (NETWORK_CODES.has(code) || /^(08|57P|53300)/.test(code))) return true;
  return NETWORK_MESSAGES.test(error.message);
}

function translate(error: unknown): unknown {
  return isUnavailable(error) ? new DatabaseUnavailableError(error) : error;
}

const RETRY_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000];

/**
 * Repeats `work` while the database does not answer: for results that only
 * exist in memory and cannot be asked for again.
 */
export async function whenAvailable<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof DatabaseUnavailableError)) throw error;
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "23505";
}

/** `?` placeholders become `$1`, `$2`… (no statement uses `?` for anything else). */
function numbered(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${(index += 1)}`);
}

/** PostgreSQL text cannot hold the NUL character, which test output may contain. */
function storable(params: SqlValue[]): SqlValue[] {
  const clean = <V>(value: V) => (typeof value === "string" ? value.replaceAll("\0", "") : value) as V;
  return params.map((value) => (Array.isArray(value) ? value.map(clean) as SqlValue : clean(value)));
}

function isLocal(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname);
}

function serverEngine(target: { url: string; schema?: string | undefined }): Engine {
  let url: URL;
  try {
    url = new URL(target.url);
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL address.");
  }
  if (!/^postgres(ql)?:$/.test(url.protocol) || !url.hostname) throw new Error("DATABASE_URL must start with postgresql:// and name a server.");

  // TLS is decided here, not by the address: always verified, except on this machine.
  for (const option of ["sslmode", "sslrootcert", "sslcert", "sslkey", "channel_binding", "ssl"]) url.searchParams.delete(option);

  const pool = new pg.Pool({
    connectionString: url.href,
    ssl: isLocal(url.hostname) ? false : { rejectUnauthorized: true },
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    query_timeout: 30_000,
    keepAlive: true,
    ...(target.schema ? { options: `-c search_path=${target.schema}` } : {}),
  });

  // An idle connection closed by the server: the pool replaces it.
  pool.on("error", () => undefined);

  const executeWith = (client: Pick<pg.PoolClient, "query">): Execute => async (sql, params) => {
    const result = await client.query(sql, params);
    return { rows: result.rows as unknown[], changes: result.rowCount ?? 0 };
  };

  return {
    execute: executeWith(pool as unknown as pg.PoolClient),
    script: async (sql, execute) => void await execute(sql, []),
    transaction: async (work) => {
      const client = await pool.connect();
      let broken: Error | undefined;
      const onError = (error: Error) => { broken = error; };
      client.on("error", onError);

      try {
        await client.query("BEGIN");
        const result = await work(executeWith(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch((failure: Error) => { broken = failure; });
        throw error;
      } finally {
        client.off("error", onError);
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

async function embeddedEngine(directory: string | undefined): Promise<Engine> {
  let release: (() => void) | undefined;
  let db: PGlite;

  if (directory) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    release = await lockDirectory(`${directory}.lock`);
  }

  try {
    const { PGlite: Embedded } = await import("@electric-sql/pglite");
    db = await Embedded.create(directory ? join(directory) : "memory://");
  } catch (error) {
    release?.();
    throw error;
  }

  const executeWith = (client: Pick<PGlite, "query">): Execute => async (sql, params) => {
    const result = await client.query(sql, params);
    return { rows: result.rows, changes: result.affectedRows ?? 0 };
  };

  return {
    execute: executeWith(db),
    script: async (sql, execute) => {
      for (const statement of sql.split(/;\s*\n/)) if (statement.trim()) await execute(statement, []);
    },
    transaction: (work) => db.transaction((tx) => work(executeWith(tx as unknown as PGlite))),
    close: async () => {
      try {
        await db.close();
      } finally {
        release?.();
      }
    },
  };
}

let engine: Engine | undefined;

/** The transaction the current async call chain runs in, if any. */
const currentTransaction = new AsyncLocalStorage<{ execute: Execute; open: boolean }>();

function active(): Engine {
  if (!engine) throw new Error("Database is not open. Call openDatabase() during startup.");
  return engine;
}

async function execute(sql: string, params: SqlValue[]): Promise<QueryResult> {
  const transaction = currentTransaction.getStore();
  try {
    return await (transaction?.open ? transaction.execute : active().execute)(numbered(sql), storable(params));
  } catch (error) {
    throw translate(error);
  }
}

/** Every row of a query. */
export async function all<Row>(sql: string, ...params: SqlValue[]): Promise<Row[]> {
  return (await execute(sql, params)).rows as Row[];
}

/** The first row of a query, or undefined. */
export async function one<Row>(sql: string, ...params: SqlValue[]): Promise<Row | undefined> {
  return (await all<Row>(sql, ...params))[0];
}

/** Runs a statement; returns how many rows it changed. */
export async function run(sql: string, ...params: SqlValue[]): Promise<number> {
  return (await execute(sql, params)).changes;
}

/**
 * Runs `work` in a transaction: every query made inside it takes part, and
 * everything is undone if it throws. Inside another transaction it joins it.
 * Transactions with the same `lock` run one after the other, across
 * processes: use it when `work` reads something to decide what to write.
 */
export async function transaction<T>(work: () => Promise<T>, lock?: string): Promise<T> {
  if (currentTransaction.getStore()?.open) {
    if (lock) await takeLock(lock);
    return work();
  }

  try {
    return await active().transaction((executeInside) => {
      const scope = { execute: executeInside, open: true };
      return currentTransaction.run(scope, async () => {
        try {
          if (lock) await takeLock(lock);
          return await work();
        } finally {
          scope.open = false;
        }
      });
    });
  } catch (error) {
    throw translate(error);
  }
}

async function takeLock(name: string): Promise<void> {
  await execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [`qualnexa:${name}`]);
}

export async function schemaVersion(): Promise<number> {
  return (await one<{ version: number }>("SELECT COALESCE(MAX(version), 0)::int AS version FROM schema_migrations"))?.version ?? 0;
}

/** Applies pending migrations, each complete or not at all. */
export async function migrate(migrations: readonly string[] = MIGRATIONS): Promise<void> {
  for (;;) {
    const done = await transaction(async () => {
      await run("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
      const version = await schemaVersion();
      if (version > migrations.length) throw new Error(`The database was created by a newer version of Qualnexa (schema ${version}).`);
      const next = migrations[version];
      if (next === undefined) return true;

      await active().script(next, execute);
      await run("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", version + 1, new Date().toISOString());
      return false;
    }, "migrations");

    if (done) return;
  }
}

/** Opens the database, applies pending migrations and makes it the one the stores use. */
export async function openDatabase(target: DatabaseTarget, migrations: readonly string[] = MIGRATIONS): Promise<void> {
  await closeDatabase();
  engine = "url" in target ? serverEngine(target) : await embeddedEngine("directory" in target ? target.directory : undefined);

  try {
    await migrate(migrations);
  } catch (error) {
    await closeDatabase();
    throw error;
  }
}

export async function closeDatabase(): Promise<void> {
  const closing = engine;
  engine = undefined;
  await closing?.close();
}
