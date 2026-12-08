import type {
  ProjectManifest,
} from "../project/model.js";

import type {
  BuildInvocation,
  ExecutionPlan,
  ExecutionTestResult,
  InvocationContext,
  ProcessOutputListener,
  ProcessResult,
  ProcessSpawnListener,
  ProcessSpecification,
  SelectedTest,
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

/**
 * Knows how one framework names its tests in JUnit XML and finds the planned
 * catalog test a result belongs to. Returns undefined when there is no match
 * or more than one: a missing link is better than a wrong one.
 */
export interface TestResultLinker {
  readonly frameworkIds: readonly string[];

  link(
    result: ExecutionTestResult,
    candidates: readonly SelectedTest[],
  ): SelectedTest | undefined;
}
