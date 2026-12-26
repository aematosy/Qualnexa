import { randomUUID } from "node:crypto";
import { copyFile, mkdir, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

import { segmentsOf, type FileSource, type FileStore, type StoredFile } from "./file-store.js";

/** Files in a folder of this machine: a key is the path inside it. */
export class LocalFileStore implements FileStore {
  constructor(private readonly root: string) {}

  pathOf(key: string): string {
    const segments = segmentsOf(key);
    // On Windows a segment could still climb with its own separator or name a drive.
    if (sep === "\\" && segments.some((segment) => /[\\:]/.test(segment))) throw new Error("Invalid file key.");
    return join(this.root, ...segments);
  }

  async put(key: string, source: FileSource): Promise<void> {
    const destination = this.pathOf(key);
    const temporary = `${destination}.${randomUUID()}.tmp`;
    await mkdir(dirname(destination), { recursive: true });

    try {
      if ("path" in source) await copyFile(source.path, temporary);
      else await writeFile(temporary, source.content, { flush: true });
      // Nobody ever reads half a file.
      await rename(temporary, destination);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async open(key: string): Promise<StoredFile | undefined> {
    let file;
    try {
      file = await open(this.pathOf(key), "r");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return undefined;
      throw error;
    }

    const stats = await file.stat();
    if (!stats.isFile()) {
      await file.close();
      return undefined;
    }
    return { stream: file.createReadStream(), sizeBytes: stats.size };
  }

  async list(prefix: string): Promise<string[]> {
    try {
      const entries = await readdir(this.pathOf(prefix), { recursive: true, withFileTypes: true });
      return entries.filter((entry) => entry.isFile()).map((entry) => relative(this.root, join(entry.parentPath, entry.name)).split(sep).join("/"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async remove(keyOrPrefix: string): Promise<void> {
    await rm(this.pathOf(keyOrPrefix), { recursive: keyOrPrefix.endsWith("/"), force: true });
  }
}
