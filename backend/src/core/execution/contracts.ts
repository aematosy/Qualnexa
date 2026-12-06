import type {
  ProjectManifest,
} from "../project/model.js";

import type {
  BuildInvocation,
  ExecutionPlan,
  InvocationContext,
  ProcessOutputListener,
  ProcessResult,
  ProcessSpawnListener,
  ProcessSpecification,
} from "./model.js";

export interface ExecutionRecipeProvider {
  supports(
    project: ProjectManifest,
  ): boolean;

  createInvocation(
    project: ProjectManifest,
    plan: ExecutionPlan,
    context?: InvocationContext,
  ): Promise<BuildInvocation>;

  /**
   * Whether this recipe can run exactly the plan's selection. When it
   * cannot, the plan must say so instead of running every test.
   */
  canApplySelection(
    project: ProjectManifest,
    plan: ExecutionPlan,
  ): boolean;
}

export interface BuildCommandAdapter {
  supports(
    project: ProjectManifest,
  ): boolean;

  createProcessSpecification(
    project: ProjectManifest,
    invocation: BuildInvocation,
  ): ProcessSpecification;
}

export interface ProcessExecutor {
  execute(
    specification: ProcessSpecification,
    onOutput?: ProcessOutputListener,
    onSpawn?: ProcessSpawnListener,
  ): Promise<ProcessResult>;
}