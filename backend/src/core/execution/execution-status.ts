import type {
  ExecutionJob,
  ExecutionJobStatus,
  ExecutionLifecycleStatus,
  ExecutionResult,
  ExecutionTestResultStatus,
} from "./model.js";

import {
  allTestsSkipped,
} from "./execution-outcome.js";

/** PASSED/FAILED/NO_RESULTS finished normally; ERROR/TIMEOUT broke; the rest map 1:1. */
export function deriveLifecycleStatus(
  status: ExecutionJobStatus,
): ExecutionLifecycleStatus {
  switch (status) {
    case "PASSED":
    case "FAILED":
    case "NO_RESULTS":
      return "COMPLETED";
    case "TIMEOUT":
      return "ERROR";
    default:
      return status;
  }
}

/** What the parsed results say about the tests, if anything. */
export function deriveTestResultStatus(
  result: ExecutionResult | undefined,
): ExecutionTestResultStatus {
  // Skipped tests give no verdict either.
  if (!result || result.total === 0 || allTestsSkipped(result)) {
    return "NO_RESULTS";
  }

  if (result.failed > 0) {
    return "FAILED";
  }

  return result.passed + result.flaky < result.total
    ? "PARTIAL"
    : "PASSED";
}

/** Returns the job with its derived status fields filled in. */
export function withDerivedStatus<T extends ExecutionJob>(
  job: T,
): T {
  return {
    ...job,
    // Results stored before per-test details existed lack these lists.
    result: job.result
      ? {
          ...job.result,
          tests: job.result.tests ?? [],
          failures: job.result.failures ?? [],
        }
      : undefined,
    lifecycleStatus: deriveLifecycleStatus(job.status),
    testResultStatus:
      job.status === "QUEUED" || job.status === "RUNNING"
        ? undefined
        : deriveTestResultStatus(job.result),
  };
}
