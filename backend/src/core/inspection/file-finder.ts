import {
  readdir,
} from "node:fs/promises";

import {
  extname,
  resolve,
} from "node:path";

/** Folders where no test of a project is looked for. */
export const ignoredDirectories: ReadonlySet<string> =
  new Set([
    ".git",
    ".idea",
    ".vscode",
    "node_modules",
    "target",
    "build",
    ".gradle",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
  ]);

export async function findFiles(
  root: string,
  predicate: (
    path: string,
    name: string,
  ) => boolean,
): Promise<string[]> {

  const result: string[] = [];

  async function visit(
    directory: string,
  ): Promise<void> {

    const entries =
      await readdir(
        directory,
        {
          withFileTypes: true,
        },
      );

    for (const entry of entries) {
      // Hidden entries are never part of a project's tests: this also drops
      // macOS metadata (._x.feature, .DS_Store) created on non-APFS disks.
      if (
        entry.name.startsWith(".") ||
        ignoredDirectories.has(
          entry.name,
        )
      ) {
        continue;
      }

      const fullPath =
        resolve(
          directory,
          entry.name,
        );

      if (entry.isDirectory()) {
        await visit(fullPath);
        continue;
      }

      if (
        entry.isFile() &&
        predicate(
          fullPath,
          entry.name,
        )
      ) {
        result.push(fullPath);
      }
    }
  }

  await visit(root);

  return result;
}

export function hasExtension(
  name: string,
  ...extensions: string[]
): boolean {
  return extensions.includes(
    extname(name).toLowerCase(),
  );
}
