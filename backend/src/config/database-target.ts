import { join } from "node:path";

import type { DatabaseTarget } from "../infrastructure/persistence/database.js";
import { dataDirectory } from "./data-dir.js";

/**
 * The PostgreSQL server of DATABASE_URL or, without it, a PostgreSQL embedded
 * in the data directory that needs no installation.
 */
export function databaseTarget(env: NodeJS.ProcessEnv = process.env): DatabaseTarget {
  const url = env.DATABASE_URL?.trim();
  if (!url) return { directory: join(dataDirectory(), "postgres") };

  // The generated key lives on the disk of the server, which may be lost on every deploy.
  if (!env.QUALNEXA_SECRET_KEY?.trim()) {
    throw new Error("QUALNEXA_SECRET_KEY is required with DATABASE_URL: it protects the secrets saved from Settings.");
  }

  return { url };
}
