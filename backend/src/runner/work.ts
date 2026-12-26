import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { mainDataDirectory } from "../config/data-dir.js";

/** How long the files of a run that Qualnexa did not confirm stay here, to find out what happened. */
export const KEEP_DAYS = 7;
/** How long this computer remembers that it already began a run. */
const REMEMBER_DAYS = 90;
const DAY_MS = 86_400_000;

/**
 * Inside the data directory of the runner: a folder for each run, and an empty
 * file for each one that began. Earlier versions also used the last two.
 */
type Root = "work" | "attempts" | "artifacts" | "reports";
/** Names given by Qualnexa. Without dots nor separators none can lead to another folder. */
const NAME = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * The real path of `name` in `root`, or undefined when it is not there or is
 * not of Qualnexa: links are never followed, so nothing outside of the data
 * directory of the runner can be deleted.
 */
function owned(root: Root | undefined, name: string): { path: string; changedAt: number } | undefined {
  if (!NAME.test(name)) return undefined;
  try {
    const managed = realpathSync(mainDataDirectory());
    const folder = root ? join(managed, root) : managed;
    if (realpathSync(folder) !== folder) return undefined;
    const path = join(folder, name);
    const stat = lstatSync(path);
    return (root === "attempts" ? stat.isFile() : stat.isDirectory()) ? { path, changedAt: stat.mtimeMs } : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function remove(root: Root | undefined, name: string): void {
  const found = owned(root, name);
  if (!found) return;
  try {
    rmSync(found.path, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // In use by another program: it expires.
  }
}

function namesIn(root: Root): string[] {
  try {
    return readdirSync(join(mainDataDirectory(), root));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

interface Note {
  project: string;
  startedAt: string;
  /** Why its files were kept. */
  kept?: string;
}

function readNote(path: string): Partial<Note> {
  try {
    return JSON.parse(readFileSync(join(path, "run.json"), "utf8")) as Note;
  } catch {
    return {};
  }
}

const writeNote = (path: string, note: Partial<Note>) => writeFileSync(join(path, "run.json"), `${JSON.stringify(note, null, 2)}\n`, { mode: 0o600 });

/**
 * Notes, before anything runs, that this execution began here, and creates its
 * folder. Undefined when it had already begun: whatever Qualnexa sends twice,
 * its tests run once. The system creates the file only if it is not there, and
 * it is written to the disk before going on: it survives a crash.
 */
export function beginWork(executionId: string, project: string): string | undefined {
  if (!NAME.test(executionId)) throw new Error("The execution has no valid identifier.");
  for (const root of ["work", "attempts"]) mkdirSync(join(mainDataDirectory(), root), { recursive: true, mode: 0o700 });
  try {
    const attempt = openSync(join(mainDataDirectory(), "attempts", executionId), "wx", 0o600);
    fsyncSync(attempt);
    closeSync(attempt);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return undefined;
    throw error;
  }
  const path = join(mainDataDirectory(), "work", executionId);
  mkdirSync(path, { mode: 0o700 });
  writeNote(path, { project, startedAt: new Date().toISOString() });
  return path;
}

/** Qualnexa has everything of it: only that it began is remembered. */
export function clearWork(executionId: string): void {
  remove("work", executionId);
}

/** No process of it was started: it may be tried again. */
export function undoWork(executionId: string): void {
  remove("work", executionId);
  remove("attempts", executionId);
}

/** Leaves the files of an execution that Qualnexa did not confirm. Returns where. */
export function keepWork(executionId: string, reason: string): string | undefined {
  const path = owned("work", executionId)?.path;
  if (path) writeNote(path, { ...readNote(path), kept: reason });
  return path;
}

/** Deletes what is too old. */
export function forgetOldWork(now = Date.now()): void {
  for (const root of ["work", "attempts", "artifacts", "reports"] as const) {
    const limit = now - (root === "attempts" ? REMEMBER_DAYS : KEEP_DAYS) * DAY_MS;
    for (const name of namesIn(root)) if ((owned(root, name)?.changedAt ?? now) < limit) remove(root, name);
  }
}

/** After a start: what an engine that died left half way. It is never resumed nor sent. */
export function recoverWork(log: (text: string) => void): void {
  // Earlier versions wrote their database here. Qualnexa already has what it had.
  remove(undefined, "postgres");
  forgetOldWork();
  for (const executionId of namesIn("work")) {
    const path = owned("work", executionId)?.path;
    if (!path || readNote(path).kept) continue;
    keepWork(executionId, "The engine stopped before Qualnexa confirmed the result.");
    log(`An earlier run was interrupted. Its files stay ${KEEP_DAYS} days in ${path}.`);
  }
}
