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
