import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** A folder this computer shares with Qualnexa. */
export interface SharedFolder {
  id: string;
  name: string;
  path: string;
}

export interface RunnerConfig {
  /** Address of the published Qualnexa. */
  server?: string | undefined;
  /** Opens this computer's part of Qualnexa: never printed. */
  token?: string | undefined;
  folders: SharedFolder[];
  /** Folders whose projects can be chosen from Qualnexa. */
  roots: string[];
}

/** Where the runner keeps its settings, its log and what it is running. Apart from a local Qualnexa. */
export function runnerDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return env.QUALNEXA_RUNNER_DIR?.trim() || join(homedir(), ".qualnexa-runner");
}

export const pidFile = () => join(runnerDirectory(), "runner.pid");
/** Asks the runner to end: Windows has no signal for a program without a window. */
export const stopFile = () => join(runnerDirectory(), "stop");

const file = () => join(runnerDirectory(), "config.json");

export function readConfig(): RunnerConfig {
  try {
    const saved = JSON.parse(readFileSync(file(), "utf8")) as Partial<RunnerConfig>;
    return { ...saved, folders: saved.folders ?? [], roots: saved.roots ?? [] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { folders: [], roots: [] };
    throw new Error(`The settings of the runner cannot be read (${file()}).`, { cause: error });
  }
}

export function writeConfig(config: RunnerConfig): void {
  mkdirSync(runnerDirectory(), { recursive: true, mode: 0o700 });
  const temporary = `${file()}.${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  // Only its owner may read the token (Windows already keeps the profile folder private).
  if (process.platform !== "win32") chmodSync(temporary, 0o600);
  renameSync(temporary, file());
}

/** Changes whenever the settings do. */
export function configVersion(): number {
  try {
    return statSync(file()).mtimeMs;
  } catch {
    return 0;
  }
}

export function withFolder(config: RunnerConfig, path: string, name: string): RunnerConfig {
  return config.folders.some((folder) => folder.path === path)
    ? config
    : { ...config, folders: [...config.folders, { id: randomUUID(), name, path }] };
}

export function withRoot(config: RunnerConfig, path: string): RunnerConfig {
  return config.roots.includes(path) ? config : { ...config, roots: [...config.roots, path] };
}

/** `https://host`, or an http address of this same machine (to try it). */
export function serverAddress(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && local))) {
    throw new Error("The address of Qualnexa must start with https://.");
  }
  return url.origin;
}
