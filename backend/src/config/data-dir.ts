import {
  AsyncLocalStorage,
} from "node:async_hooks";

import {
  fileURLToPath,
} from "node:url";

import {
  dirname,
  resolve,
} from "node:path";

const backendRoot =
  resolve(
    dirname(
      fileURLToPath(
        import.meta.url,
      ),
    ),
    "..",
    "..",
  );

const inside =
  new AsyncLocalStorage<string>();

/** Whatever `work` starts keeps its data in `directory`. */
export function insideDirectory<T>(
  directory: string,
  work: () => T,
): T {
  return inside.run(directory, work);
}

/**
 * Directory holding everything Qualnexa persists (database and artifacts).
 * Configurable with QUALNEXA_DATA_DIR; defaults to backend/.data.
 *
 * Read lazily: server.ts loads .env after ES module imports are evaluated.
 */
export function dataDirectory(): string {
  return inside.getStore() ?? mainDataDirectory();
}

/** The one of the whole program, also from inside `insideDirectory`. */
export function mainDataDirectory(): string {

  const configured =
    process.env.QUALNEXA_DATA_DIR?.trim();

  return configured
    ? resolve(configured)
    : resolve(
        backendRoot,
        ".data",
      );
}
