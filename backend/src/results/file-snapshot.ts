import {
  readdir,
  stat,
} from "node:fs/promises";

import {
  join,
} from "node:path";

/** File path → signature, taken before an execution starts. */
export type FileSnapshot = Map<string, string>;

/**
 * Changes whenever a file is created or rewritten. The change time is part of
 * it because some tools copy files keeping their original modification time.
 */
async function signatureOf(
  filePath: string,
): Promise<string | undefined> {
  try {
    const stats = await stat(filePath);
    return `${stats.mtimeMs}:${stats.ctimeMs}:${stats.size}`;
  } catch {
    return undefined;
  }
}

/** Every regular file under `path` (or `path` itself when it is a file). */
export async function listFiles(
  path: string,
): Promise<string[]> {

  const stats =
    await stat(path).catch(
      () => undefined,
    );

  if (!stats) {
    return [];
  }

  if (stats.isFile()) {
    return [path];
  }

  const entries =
    await readdir(path, { withFileTypes: true })
      .catch(() => []);

  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(path, entry.name);

    if (entry.isDirectory()) {
      files.push(...await listFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

export async function addToSnapshot(
  snapshot: FileSnapshot,
  files: string[],
): Promise<void> {
  for (const file of files) {
    const signature = await signatureOf(file);

    if (signature) {
      snapshot.set(file, signature);
    }
  }
}

/**
 * Whether the file was created or rewritten since the snapshot. Without one,
 * every existing file counts.
 */
export async function changedSince(
  baseline: FileSnapshot | undefined,
  filePath: string,
): Promise<boolean> {
  const signature = await signatureOf(filePath);

  return signature !== undefined &&
    baseline?.get(filePath) !== signature;
}
