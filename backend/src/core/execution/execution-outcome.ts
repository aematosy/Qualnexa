import type {
  ExecutionJobStatus,
  ExecutionResult,
} from "./model.js";

export interface ProcessOutcomeInput {
  wasCancelled: boolean;

  timedOut: boolean;

  timeoutMs: number;

  exitCode: number;

  result?: ExecutionResult | undefined;

  /** Tests the plan expected to run, to explain an empty report. */
  plannedTestCount?: number | undefined;

  /** Result files of this execution that are damaged. */
  unreadableReports?: string[] | undefined;
}

export interface ExecutionOutcome {
  status: ExecutionJobStatus;

  error?: string | undefined;
}

/** Whether there are results but every test was skipped: nothing was verified. */
export function allTestsSkipped(
  result: ExecutionResult,
): boolean {
  return result.total > 0 &&
    result.failed === 0 &&
    result.skipped >= result.total;
}

export function describeUnreadableReports(
  files: string[],
): string {
  const shown = files.slice(0, 3).join(", ");
  const more = files.length > 3 ? ` and ${files.length - 3} more` : "";

  return `${files.length} result file(s) are damaged and could not be read (${shown}${more}), so the results are incomplete.`;
}

export function describeSkippedTests(
  result: ExecutionResult,
): string {
  return `All ${result.total} test(s) were skipped, so nothing was verified.`;
}

/**
 * Decides the final status of a process that ran to completion.
 *
 * Only parsed test results can prove that tests ran: a non-zero exit code
 * on its own does not distinguish failing tests from a broken build, a bad
 * command or a crashed runner, so without results it is reported as ERROR.
 * Likewise, exit code 0 without any test result is NO_RESULTS, not PASSED,
 * and so is a run whose tests were all skipped. With damaged result files the
 * missing part may hide failures, so the run is never green.
 */
export function resolveProcessOutcome(
  input: ProcessOutcomeInput,
): ExecutionOutcome {

  if (input.wasCancelled) {
    return {
      status:
        "CANCELLED",

      error:
        "Execution was stopped by the user.",
    };
  }

  if (input.timedOut) {
    return {
      status:
        "TIMEOUT",

      error:
        `Execution timed out after ${formatDuration(input.timeoutMs)}.`,
    };
  }

  const unreadable =
    input.unreadableReports ?? [];

  if (unreadable.length > 0) {
    return {
      status:
        input.result && input.result.failed > 0
          ? "FAILED"
          : "ERROR",

      error:
        describeUnreadableReports(unreadable),
    };
  }

  // A report that lists no tests proves that nothing ran: never a PASSED,
  // and an ERROR when the process failed as well.
  if (input.result && input.result.total === 0) {
    const planned =
      input.plannedTestCount && input.plannedTestCount > 0
        ? `${input.plannedTestCount} test(s) were planned but `
        : "";

    return {
      status:
        input.exitCode === 0
          ? "NO_RESULTS"
          : "ERROR",

      error:
        `No tests were executed: ${planned}the framework reported 0 tests. ` +
        "They may be excluded by the project's runner (tags such as @ignore, filters) or the selection matched nothing.",
    };
  }

  const result =
    input.result;

  if (result) {
    if (result.failed > 0) {
      return {
        status:
          "FAILED",
      };
    }

    if (input.exitCode !== 0) {
      return {
        status:
          "ERROR",

        error:
          `None of the ${result.total} reported test(s) failed, but the process exited with code ${input.exitCode}. ` +
          "Check the logs for build or runner errors.",
      };
    }

    if (allTestsSkipped(result)) {
      return {
        status:
          "NO_RESULTS",

        error:
          describeSkippedTests(result),
      };
    }

    return {
      status:
        "PASSED",
    };
  }

  if (input.exitCode === 0) {
    return {
      status:
        "NO_RESULTS",

      error:
        "The process finished with exit code 0, but no test results were found, so Qualnexa cannot tell whether tests ran. " +
        "Make sure the command writes a JUnit XML report.",
    };
  }

  return {
    status:
      "ERROR",

    error:
      `The process exited with code ${input.exitCode} and no test results were found, ` +
      "so Qualnexa cannot tell whether tests ran. Check the logs.",
  };
}

function formatDuration(
  ms: number,
): string {

  return ms < 60000
    ? `${Math.round(ms / 1000)} second(s)`
    : `${Math.round(ms / 60000)} minute(s)`;
}

export function describeUnexpectedError(
  error: unknown,
  fallback: string,
): string {

  if (!(error instanceof Error)) {
    return fallback;
  }

  const code =
    (error as NodeJS.ErrnoException).code;

  if (code === "ENOENT") {
    return `Unable to start the process: command not found or working directory does not exist (${error.message}).`;
  }

  if (code === "EACCES") {
    return `Unable to start the process: permission denied (${error.message}).`;
  }

  return error.message;
}
