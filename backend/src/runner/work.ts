import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { dataDirectory } from "../config/data-dir.js";

/** How long the files of a run that Qualnexa did not confirm stay here, to find out what happened. */
export const KEEP_DAYS = 7;

/** The folders of the runner where an execution leaves files, inside its data directory. */
type Root = "work" | "artifacts" | "reports";
/** Names given by Qualnexa. Without dots nor separators none can lead to another folder. */
const NAME = /^[A-Za-z0-9_-]{1,100}$/;

interface Note {
  jobId?: string;
  project?: string;
  /** Why its files were kept. */
  kept?: string;
}

/**
 * The real folder `name` of `root`, or undefined when it is not there or is
 * not of Qualnexa: links are never followed, so nothing outside of the data
 * directory of the runner can be moved or deleted.
 */
function owned(root: Root | undefined, name: string): string | undefined {
  if (!NAME.test(name)) return undefined;
  try {
    const managed = realpathSync(dataDirectory());
    const folder = root ? join(managed, root) : managed;
    if (realpathSync(folder) !== folder) return undefined;
    const path = join(folder, name);
    return lstatSync(path).isDirectory() ? path : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function remove(root: Root | undefined, name: string): void {
  const path = owned(root, name);
  if (!path) return;
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // In use by another program: it expires.
  }
}

function readNote(path: string): Note {
  try {
    return JSON.parse(readFileSync(join(path, "run.json"), "utf8")) as Note;
  } catch {
    return {};
  }
}

const writeNote = (path: string, note: Note) => writeFileSync(join(path, "run.json"), `${JSON.stringify(note, null, 2)}\n`, { mode: 0o600 });

/** Names of the folders of `root`. Files and links are not of Qualnexa. */
function namesIn(root: Root): string[] {
  try {
    return readdirSync(join(dataDirectory(), root), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/**
 * Notes that an execution begins here. False when it had already begun: an
 * engine that died before telling Qualnexa receives the same one again, and
 * its tests must not run twice.
 */
export function beginWork(executionId: string): boolean {
  if (!NAME.test(executionId)) throw new Error("The execution has no valid identifier.");
  const root = join(dataDirectory(), "work");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  try {
    mkdirSync(join(root, executionId), { mode: 0o700 });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/** Which files are of this execution, for whoever finds them after a crash. */
export function noteWork(executionId: string, jobId: string, project: string): void {
  const path = owned("work", executionId);
  if (path) writeNote(path, { jobId, project });
}

/** Qualnexa has everything of it, or nothing was run: its files are not needed. */
export function clearWork(executionId: string, jobId?: string): void {
  if (jobId) {
    remove("artifacts", jobId);
    remove("reports", jobId);
  }
  remove("work", executionId);
}

/** Leaves together the files of an execution that Qualnexa did not confirm. Returns where. */
export function keepWork(executionId: string, reason: string): string | undefined {
  const path = owned("work", executionId);
  if (!path) return undefined;
  const note = readNote(path);
  for (const root of ["artifacts", "reports"] as const) {
    const files = note.jobId && owned(root, note.jobId);
    // One that cannot be moved stays where it is, and expires there.
    if (files) try { renameSync(files, join(path, root)); } catch { /* Still in use by another program. */ }
  }
  writeNote(path, { ...note, kept: reason });
  return path;
}

/** Deletes what was kept for longer than `KEEP_DAYS`. */
export function forgetOldWork(now = Date.now()): void {
  for (const root of ["work", "artifacts", "reports"] as const) {
    for (const name of namesIn(root)) {
      const path = owned(root, name);
      if (path && now - statSync(path).mtimeMs > KEEP_DAYS * 86_400_000) remove(root, name);
    }
  }
}

/** After a start: what an engine that died left half way. It is never resumed nor sent. */
export function recoverWork(log: (text: string) => void): void {
  // Earlier versions wrote their database here. Qualnexa already has what it had.
  remove(undefined, "postgres");
  forgetOldWork();
  for (const executionId of namesIn("work")) {
    const path = owned("work", executionId);
    if (!path || readNote(path).kept) continue;
    keepWork(executionId, "The engine stopped before Qualnexa confirmed the result.");
    log(`An earlier run was interrupted. Its files stay ${KEEP_DAYS} days in ${path}.`);
  }
}
