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

/**
 * Directory holding everything Qualnexa persists (database and artifacts).
 * Configurable with QUALNEXA_DATA_DIR; defaults to backend/.data.
 *
 * Read lazily: server.ts loads .env after ES module imports are evaluated.
 */
export function dataDirectory(): string {

  const configured =
    process.env.QUALNEXA_DATA_DIR?.trim();

  return configured
    ? resolve(configured)
    : resolve(
        backendRoot,
        ".data",
      );
}
