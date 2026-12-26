import { emitExecutionFinished } from "./execution-events.js";
import { appendLogEntries } from "./execution-log-store.js";
import { saveExecutionJob } from "./execution-store.js";
import type { ExecutionJob } from "./model.js";

/** Ends an execution that runs somewhere else without having received a result. */
export async function closeExecution(job: ExecutionJob, status: "CANCELLED" | "ERROR", error: string, now = Date.now()): Promise<ExecutionJob> {
  const finishedAt = new Date(now).toISOString();
  appendLogEntries(job.id, [{ stream: "system", text: `Finished: ${status} — ${error}` }]);
  const closed = await saveExecutionJob({
    ...job, status, error, finishedAt,
    durationMs: job.startedAt ? Math.max(0, now - Date.parse(job.startedAt)) : undefined,
  });
  emitExecutionFinished(closed);
  return closed;
}
