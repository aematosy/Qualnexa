/** Time limit of an execution whose configuration does not set one. */
export const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

/** Time a process has to end after SIGTERM before it gets SIGKILL. */
export const KILL_ESCALATION_MS = 5000;

const DEFAULT_MAX_CONCURRENT_EXECUTIONS = 2;

const HIGHEST_MAX_CONCURRENT_EXECUTIONS = 32;

/** Executions that may run at once (QUALNEXA_MAX_CONCURRENT_EXECUTIONS, 1 to 32). */
export function maxConcurrentExecutions(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const value = Number(env.QUALNEXA_MAX_CONCURRENT_EXECUTIONS);

  return Number.isInteger(value) && value >= 1 && value <= HIGHEST_MAX_CONCURRENT_EXECUTIONS
    ? value
    : DEFAULT_MAX_CONCURRENT_EXECUTIONS;
}
