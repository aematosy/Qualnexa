import type {
  ExecutionJobStatus,
  ExecutionListPage,
} from "../types/execution-job";

export interface ExecutionQuery {
  projectId?: string;
  statuses?: ExecutionJobStatus[];
  branch?: string;
  environment?: string;
  limit: number;
  cursor?: string;
}

/** Execution history, newest first (GET /api/executions). */
export async function fetchExecutions({ statuses = [], limit, ...filters }: ExecutionQuery): Promise<ExecutionListPage> {
  const query = new URLSearchParams({ limit: String(limit) });

  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }

  for (const status of statuses) query.append("status", status);

  const response = await fetch(`/api/executions?${query.toString()}`);
  if (!response.ok) throw new Error("Unable to load the executions.");
  return (await response.json()) as ExecutionListPage;
}

export function isActive(status: ExecutionJobStatus): boolean {
  return status === "QUEUED" || status === "RUNNING";
}
