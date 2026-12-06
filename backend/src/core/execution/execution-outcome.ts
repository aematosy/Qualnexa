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
}

export interface ExecutionOutcome {
  status: ExecutionJobStatus;

  error?: string | undefined;
}

/**
 * Decides the final status of a process that ran to completion.
 *
 * Only parsed test results can prove that tests ran: a non-zero exit code
 * on its own does not distinguish failing tests from a broken build, a bad
 * command or a crashed runner, so without results it is reported as ERROR.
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

  // A report that lists no tests proves that nothing ran: never a PASSED.
  if (input.result && input.result.total === 0) {
    const planned =
      input.plannedTestCount && input.plannedTestCount > 0
        ? `${input.plannedTestCount} test(s) were planned but `
        : "";

    return {
      status:
        "ERROR",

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
          `All ${result.total} reported test(s) passed, but the process exited with code ${input.exitCode}. ` +
          "Check the logs for build or runner errors.",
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
        "PASSED",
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
