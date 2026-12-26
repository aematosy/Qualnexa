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

/** What an execution needs besides its command. */
export interface PreparedEnvironment {
  /** Folders that go before those of the PATH. */
  path?: string[] | undefined;
  variables?: Record<string, string> | undefined;
  /** Program to use in place of the one of the command. */
  executable?: string | undefined;
}

export interface PreparationContext {
  log: (text: string) => void;
  signal: AbortSignal;
  /** The user wrote the command: only the tools are prepared, not the dependencies. */
  customCommand: boolean;
  /** Runs a step with its output in the log; fails when the step does. */
  run: (step: ProcessSpecification) => Promise<void>;
}

/** Gets the tools and dependencies that one ecosystem needs and this computer lacks. */
export interface EnvironmentPreparer {
  prepare(
    project: ProjectManifest,
    plan: ExecutionPlan,
    context: PreparationContext,
  ): Promise<PreparedEnvironment | undefined>;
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
