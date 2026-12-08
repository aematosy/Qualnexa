import {
  join,
} from "node:path";

import {
  dataDirectory,
} from "./data-dir.js";

/**
 * Directory owned by one execution where Qualnexa asks frameworks that do
 * not write JUnit XML by default (Playwright, Pytest) to put it.
 */
export function reportsDirectoryFor(
  jobId: string,
): string {
  return join(
    dataDirectory(),
    "reports",
    jobId,
  );
}
