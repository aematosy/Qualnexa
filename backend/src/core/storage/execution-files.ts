import { readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { dataDirectory } from "../../config/data-dir.js";
import { LocalFileStore } from "../../infrastructure/storage/local-file-store.js";
import type { FileSource, FileStore, StoredFile } from "../../infrastructure/storage/file-store.js";
import type { ExecutionJob } from "../execution/model.js";

/** Undefined while files stay in the data directory. */
let remote: FileStore | undefined;

/** Uses this service for finished files (undefined: the data directory). */
export function configureRemoteStore(store: FileStore | undefined): void {
  remote = store;
}

export function hasRemoteStore(): boolean {
  return remote !== undefined;
}

/**
 * The data directory. With a remote service it is also the waiting room:
 * what is here has not been uploaded yet, so it is always looked up first.
 */
function local(): LocalFileStore {
  return new LocalFileStore(dataDirectory());
}

const artifactsPrefix = (executionId: string) => `artifacts/${executionId}/`;
const toKey = (path: string) => path.split(sep).join("/");

export async function openFile(key: string): Promise<StoredFile | undefined> {
  // Between both looks an upload may finish: the file is in one or the other.
  return await local().open(key) ?? await remote?.open(key);
}

export function openArtifact(executionId: string, relativePath: string): Promise<StoredFile | undefined> {
  return openFile(`${artifactsPrefix(executionId)}${toKey(relativePath)}`);
}

/** Saves a file where finished files live. */
export async function storeFile(key: string, source: FileSource): Promise<void> {
  await (remote ?? local()).put(key, source);
}

/** Keys of the files under a prefix, where finished files live. */
export async function listFiles(prefix: string): Promise<string[]> {
  return (remote ?? local()).list(prefix);
}

export async function removeFile(key: string): Promise<void> {
  await remote?.remove(key);
  await local().remove(key);
}

export async function removeArtifacts(executionId: string): Promise<void> {
  await removeFile(artifactsPrefix(executionId));
}

async function filesIn(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

const PARALLEL_UPLOADS = 4;
const uploads = new Map<string, Promise<void>>();

async function upload(job: Pick<ExecutionJob, "id" | "artifacts">, store: FileStore): Promise<void> {
  const directory = join(dataDirectory(), "artifacts", job.id);
  const found = await filesIn(directory);
  if (found.length === 0) return;

  // A bundle already contains every other file of the folder.
  const [only] = job.artifacts;
  const bundle = job.artifacts.length === 1 && only?.name.toLowerCase().endsWith(".zip")
    ? found.filter((file) => toKey(relative(directory, file)) === toKey(only.relativePath))
    : [];
  const pending = bundle.length > 0 ? bundle : found;

  // After a failure nothing else starts, and what is in progress ends first.
  const failures: unknown[] = [];
  await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, async () => {
    for (let file = pending.shift(); file && failures.length === 0; file = pending.shift()) {
      try {
        await store.put(`${artifactsPrefix(job.id)}${toKey(relative(directory, file))}`, { path: file });
      } catch (error) {
        failures.push(error);
      }
    }
  }));
  if (failures.length > 0) throw failures[0];

  await local().remove(artifactsPrefix(job.id));
}

/**
 * Moves the files of a finished execution to the remote service, if there is
 * one. They leave this machine only once all of them are stored; until then
 * they are served from here and the next sweep tries again.
 */
export async function uploadArtifacts(job: Pick<ExecutionJob, "id" | "artifacts">): Promise<void> {
  if (!remote || job.artifacts.length === 0) return;

  const running = uploads.get(job.id);
  if (running) return running;

  const current = upload(job, remote).finally(() => uploads.delete(job.id));
  uploads.set(job.id, current);
  return current;
}

/** Executions with files still in the data directory. */
export async function executionsWithLocalArtifacts(): Promise<string[]> {
  try {
    const entries = await readdir(join(dataDirectory(), "artifacts"), { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Moves the logs archived in the data directory before there was a remote service. */
export async function uploadLocalLogs(): Promise<void> {
  if (!remote) return;
  const directory = join(dataDirectory(), "logs");
  for (const file of await filesIn(directory)) {
    if (!file.endsWith(".jsonl.gz")) continue;
    const key = `logs/${toKey(relative(directory, file))}`;
    await remote.put(key, { path: file });
    await local().remove(key);
  }
}
