import {
  all,
  run,
  transaction,
} from "../../infrastructure/persistence/database.js";

import {
  decryptSecret,
  encryptSecret,
} from "./secret-box.js";

import {
  normaliseSetting,
  SETTING_BY_KEY,
  SETTINGS,
  SettingValidationError,
  type SettingDefinition,
} from "./settings-catalog.js";

interface SettingRow {
  key: string;
  value: string;
  secret: number;
  updated_at: string;
  updated_by: string | null;
}

export type SettingSource = "environment" | "settings" | "default";

/** What the UI can see about one setting. Secrets never carry their value. */
export interface SettingView extends Omit<SettingDefinition, "min" | "max"> {
  min?: number | undefined;
  max?: number | undefined;
  source: SettingSource;
  /** Set by an environment variable: shown, not editable. */
  locked: boolean;
  value?: string | undefined;
  set: boolean;
  /** Last 4 characters of a secret. */
  hint?: string | undefined;
  /** Stored but not decryptable with the current master key. */
  unreadable?: boolean | undefined;
  updatedAt?: string | undefined;
  updatedBy?: string | undefined;
}

async function rows(): Promise<SettingRow[]> {
  return await all("SELECT * FROM settings") as unknown as SettingRow[];
}

/** Every request reads the configuration: a remote database is not asked each time. */
const CACHE_MS = 5_000;
let cached: { at: number; rows: Promise<SettingRow[]> } | undefined;

export function forgetSettings(): void {
  cached = undefined;
}

function recentRows(): Promise<SettingRow[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.rows;

  const reading = rows();
  cached = { at: Date.now(), rows: reading };
  reading.catch(() => {
    if (cached?.rows === reading) forgetSettings();
  });
  return reading;
}

function plain(row: SettingRow): string | undefined {
  return row.secret ? decryptSecret(row.value) : row.value;
}

function fromEnvironment(key: string, env: NodeJS.ProcessEnv): string | undefined {
  return env[key]?.trim() || undefined;
}

/**
 * The configuration every service reads: values saved from the UI,
 * overridden by any non-empty environment variable of the same name. A change
 * made by another backend process may take a few seconds to be seen.
 */
export async function effectiveEnv(env: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  const merged: NodeJS.ProcessEnv = { ...env };

  for (const row of await recentRows()) {
    if (!SETTING_BY_KEY.has(row.key) || fromEnvironment(row.key, env)) continue;
    const value = plain(row);
    if (value !== undefined) merged[row.key] = value;
  }

  return merged;
}

function hintOf(secret: string): string {
  return secret.length > 8 ? `…${secret.slice(-4)}` : "…";
}

export async function describeSettings(env: NodeJS.ProcessEnv = process.env): Promise<SettingView[]> {
  const stored = new Map((await rows()).map((row) => [row.key, row]));

  return SETTINGS.map((definition) => {
    const environmentValue = fromEnvironment(definition.key, env);
    const row = stored.get(definition.key);
    const savedValue = row ? plain(row) : undefined;
    const value = environmentValue ?? savedValue;
    const secret = definition.type === "secret";

    return {
      ...definition,
      source: environmentValue ? "environment" : savedValue !== undefined ? "settings" : "default",
      locked: Boolean(environmentValue),
      value: secret ? undefined : value,
      set: value !== undefined,
      hint: secret && value ? hintOf(value) : undefined,
      unreadable: row && savedValue === undefined ? true : undefined,
      updatedAt: row?.updated_at,
      updatedBy: row?.updated_by ?? undefined,
    } satisfies SettingView;
  });
}

/**
 * Applies a partial update (`null` clears a setting). Everything is
 * validated before anything is written; environment-locked keys and
 * unknown keys are rejected.
 */
export async function updateSettings(
  changes: Record<string, unknown>,
  updatedBy: string,
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): Promise<SettingView[]> {
  const writes: Array<{ definition: SettingDefinition; value: string | null }> = [];

  for (const [key, raw] of Object.entries(changes)) {
    const definition = SETTING_BY_KEY.get(key);
    if (!definition) throw new SettingValidationError(`Unknown setting ${key}.`);
    if (fromEnvironment(key, env)) throw new SettingValidationError(`${definition.label} is set by the environment of the backend.`);
    writes.push({ definition, value: raw === null || raw === undefined ? null : normaliseSetting(definition, raw) });
  }

  await transaction(async () => {
    for (const { definition, value } of writes) {
      if (value === null) {
        await run("DELETE FROM settings WHERE key = ?", definition.key);
        continue;
      }

      const secret = definition.type === "secret";
      await run(`
        INSERT INTO settings (key, value, secret, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, secret = excluded.secret, updated_at = excluded.updated_at, updated_by = excluded.updated_by
      `, definition.key, secret ? encryptSecret(value) : value, secret ? 1 : 0, now.toISOString(), updatedBy);
    }
  }, "settings");

  forgetSettings();

  return describeSettings(env);
}
