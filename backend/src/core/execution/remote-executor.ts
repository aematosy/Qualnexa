import type { Role } from "../accounts/account-store.js";
import type { ProjectManifest } from "../project/model.js";
import type { ExecutionJob, ExecutionPlan, ExecutionRequest } from "./model.js";

/** Runs the projects whose code is not on this machine: a connected computer, GitHub. */
export interface RemoteExecutor {
  mayRun(project: ProjectManifest, role: Role | undefined): Promise<boolean> | boolean;
  plan(project: ProjectManifest, request: ExecutionRequest): Promise<ExecutionPlan>;
  /** The same plan again returns the execution it already has. */
  start(project: ProjectManifest, plan: ExecutionPlan): Promise<{ job: ExecutionJob; created: boolean }>;
  cancel(job: ExecutionJob): Promise<void>;
}
