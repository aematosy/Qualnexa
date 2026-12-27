import {
  all,
  run,
  transaction,
} from "../../infrastructure/persistence/database.js";

import {
  INITIAL_WORKSPACE,
  type WorkspaceId,
} from "../workspaces/workspace.js";

import {
  decryptSecret,
  encryptSecret,
} from "./secret-box.js";

import {
  isOfSpace,
  normaliseSetting,
  SETTING_BY_KEY,
  SETTINGS,
  SettingValidationError,
  type SettingDefinition,
} from "./settings-catalog.js";

interface SettingRow {
  workspace_id: WorkspaceId;
  key: string;
  value: string;
  secret: number;
  updated_at: string;
  updated_by: string | null;
}

export class SettingForbiddenError extends Error {
  constructor() {
    super("Only the owner of this Qualnexa can change that.");
  }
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

/** The ones of every space: they are few, and one reading answers everyone. */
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

/** Credentials of the server that are not in the catalog. */
const SERVER_CREDENTIALS = ["ANTHROPIC_AUTH_TOKEN"];

/**
 * The environment as a space sees it. The AI and GitHub keys of the server
 * are of whoever installed it: nobody else spends them.
 */
function environmentOf(workspace: WorkspaceId, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (workspace === INITIAL_WORKSPACE) return { ...env };
  const own: NodeJS.ProcessEnv = { ...env, QUALNEXA_AI_OWN_KEYS: "true" };
  for (const key of [...SETTINGS.filter(isOfSpace).map((definition) => definition.key), ...SERVER_CREDENTIALS]) delete own[key];
  return own;
}

/** Whose value of a setting counts: the installation has one, kept with the initial space. */
function ownerOf(definition: SettingDefinition, workspace: WorkspaceId): WorkspaceId {
  return isOfSpace(definition) ? workspace : INITIAL_WORKSPACE;
}

/**
 * The configuration of a space, with the one of the installation: values saved from the UI,
 * overridden by any non-empty environment variable of the same name. A change
 * made by another backend process may take a few seconds to be seen.
 */
export async function effectiveEnv(workspace: WorkspaceId, env: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  const merged = environmentOf(workspace, env);
  const given = { ...merged };

  for (const row of await recentRows()) {
    const definition = SETTING_BY_KEY.get(row.key);
    if (!definition || row.workspace_id !== ownerOf(definition, workspace) || fromEnvironment(row.key, given)) continue;
    const value = plain(row);
    if (value !== undefined) merged[row.key] = value;
  }

  return merged;
}

/** What is of the whole installation: email, sign-in, access and storage. */
export function installationEnv(): Promise<NodeJS.ProcessEnv> {
  return effectiveEnv(INITIAL_WORKSPACE);
}

function hintOf(secret: string): string {
  return secret.length > 8 ? `…${secret.slice(-4)}` : "…";
}

/** Who asks: the owner of the installation also sees and changes what is of all of it. */
export interface SettingsScope {
  workspace: WorkspaceId;
  owner: boolean;
}

export async function describeSettings({ workspace, owner }: SettingsScope, given: NodeJS.ProcessEnv = process.env): Promise<SettingView[]> {
  const env = environmentOf(workspace, given);
  const all = await rows();

  return SETTINGS.filter((definition) => owner || isOfSpace(definition)).map((definition) => {
    const environmentValue = fromEnvironment(definition.key, env);
    const row = all.find((item) => item.key === definition.key && item.workspace_id === ownerOf(definition, workspace));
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
 * validated before anything is written; environment-locked keys, unknown
 * keys and the ones that only the owner changes are rejected.
 */
export async function updateSettings(
  scope: SettingsScope,
  changes: Record<string, unknown>,
  updatedBy: string,
  given: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): Promise<SettingView[]> {
  const env = environmentOf(scope.workspace, given);
  const writes: Array<{ definition: SettingDefinition; value: string | null }> = [];

  for (const [key, raw] of Object.entries(changes)) {
    const definition = SETTING_BY_KEY.get(key);
    if (!definition) throw new SettingValidationError(`Unknown setting ${key}.`);
    if (!scope.owner && !isOfSpace(definition)) throw new SettingForbiddenError();
    if (fromEnvironment(key, env)) throw new SettingValidationError(`${definition.label} is set by the environment of the backend.`);
    writes.push({ definition, value: raw === null || raw === undefined ? null : normaliseSetting(definition, raw) });
  }

  await transaction(async () => {
    for (const { definition, value } of writes) {
      const workspace = ownerOf(definition, scope.workspace);
      if (value === null) {
        await run("DELETE FROM settings WHERE workspace_id = ? AND key = ?", workspace, definition.key);
        continue;
      }

      const secret = definition.type === "secret";
      await run(`
        INSERT INTO settings (workspace_id, key, value, secret, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (workspace_id, key) DO UPDATE SET value = excluded.value, secret = excluded.secret, updated_at = excluded.updated_at, updated_by = excluded.updated_by
      `, workspace, definition.key, secret ? encryptSecret(value) : value, secret ? 1 : 0, now.toISOString(), updatedBy);
    }
  }, "settings");

  forgetSettings();

  return describeSettings(scope, given);
}
