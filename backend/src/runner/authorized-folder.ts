import { realpathSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { ignoredDirectories } from "../core/inspection/file-finder.js";
import type { IpcErrorCode } from "./ipc-protocol.js";

export class FolderError extends Error {
  constructor(readonly code: IpcErrorCode, message: string) {
    super(message);
  }
}

const isInside = (root: string, path: string) => path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);

/** The path as the system names it: without links, `..` or another spelling. */
function realOf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    throw new FolderError("FOLDER_NOT_FOUND", "The folder does not exist or cannot be read.");
  }
}

/**
 * The Agent already checked it; the engine does not trust that. Both paths must
 * be the real ones, and nothing that the discovery could read may lead out.
 */
export async function checkFolder(root: string, path: string): Promise<void> {
  if (realOf(root) !== root || realOf(path) !== path || !isInside(root, path)) {
    throw new FolderError("FOLDER_NOT_ALLOWED", "The folder is not inside the one that was authorised.");
  }
  if (!(await stat(path)).isDirectory()) throw new FolderError("NOT_A_FOLDER", "That is not a folder.");
  const link = await linkOutside(root, path);
  if (link) throw new FolderError("FOLDER_NOT_ALLOWED", `${relative(path, link)} is a link that leads outside of the authorised folder.`);
}

/** The first link that leaves `root`, in the folders that the discovery reads. */
async function linkOutside(root: string, folder: string): Promise<string | undefined> {
  // One that cannot be read, the discovery cannot either: it will say so.
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.startsWith(".") || ignoredDirectories.has(entry.name)) continue;
    const path = join(folder, entry.name);
    if (entry.isSymbolicLink()) {
      const target = await realpath(path).catch(() => undefined);
      if (target !== undefined && !isInside(root, target)) return path;
    } else if (entry.isDirectory()) {
      const found = await linkOutside(root, path);
      if (found) return found;
    }
  }
  return undefined;
}
