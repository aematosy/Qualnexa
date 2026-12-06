import {
  join,
} from "node:path";

import {
  dataDirectory,
} from "./data-dir.js";

export function artifactsDirectoryFor(
  jobId: string,
): string {
  return join(
    dataDirectory(),
    "artifacts",
    jobId,
  );
}

/** Root directory holding the artifacts of every execution. */
export function artifactsRoot(): string {
  return join(
    dataDirectory(),
    "artifacts",
  );
}
