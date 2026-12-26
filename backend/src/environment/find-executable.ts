import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

const isWindows = process.platform === "win32";

export function isExecutable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, isWindows ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Where the PATH finds a program, without starting it. */
export function findExecutable(name: string, path = process.env.PATH ?? ""): string | undefined {
  const names = isWindows ? [".exe", ".cmd", ".bat"].map((extension) => name + extension) : [name];
  for (const directory of path.split(delimiter).filter(Boolean)) {
    const found = names.map((file) => join(directory, file)).find(isExecutable);
    if (found) return found;
  }
  return undefined;
}
