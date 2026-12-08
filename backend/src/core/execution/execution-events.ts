import type {
  ExecutionJob,
} from "./model.js";

type Listener = (job: ExecutionJob) => void | Promise<void>;

const listeners = new Set<Listener>();

/** Subscribes to finished executions (local runs and CI publications). Returns an unsubscribe function. */
export function onExecutionFinished(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Tells listeners an execution reached its final state. Listeners run
 * later (microtask) and their failures are contained: whatever they do
 * never delays or changes the execution.
 */
export function emitExecutionFinished(job: ExecutionJob): void {
  for (const listener of listeners) {
    queueMicrotask(() => {
      try {
        void Promise.resolve(listener(job)).catch((error: unknown) => {
          console.error("execution-finished listener failed", error instanceof Error ? error.message : error);
        });
      } catch (error) {
        console.error("execution-finished listener failed", error instanceof Error ? error.message : error);
      }
    });
  }
}
