import {
  emitExecutionFinished,
} from "./execution-events.js";

import {
  randomUUID,
} from "node:crypto";

import {
  mkdir,
} from "node:fs/promises";

import {
  reportsDirectoryFor,
} from "../../config/reports-dir.js";

import type {
  ProjectManifest,
} from "../project/model.js";

import type {
  BuildCommandAdapter,
  ExecutionRecipeProvider,
  ProcessExecutor,
  TestResultLinker,
} from "./contracts.js";

import type {
  ExecutionJob,
  ExecutionPlan,
  ExecutionPreferences,
  ReadinessCheck,
  ExecutionTrigger,
  ProcessHandle,
  ProcessSpecification,
} from "./model.js";

import {
  getExecutionJob,
  saveExecutionJob,
} from "./execution-store.js";

import {
  appendLogEntries,
} from "./execution-log-store.js";

import {
  LogLineSplitter,
} from "./log-line-splitter.js";

import {
  describeUnexpectedError,
  resolveProcessOutcome,
} from "./execution-outcome.js";

import {
  buildCustomCommandSpecification,
} from "../../adapters/execution/generic/custom-command-builder.js";

import {
  applyJdkOverride,
} from "../../environment/jdk-override.js";

import {
  artifactsDirectoryFor,
} from "../../config/artifacts-dir.js";

import {
  harvestArtifacts,
} from "../../results/artifact-harvester.js";

import {
  linkTestResults,
} from "./result-linking.js";

import {
  parseJunitXmlResults,
  snapshotReports,
} from "../../results/junit-xml-results-parser.js";

import {
  parseNativeReport,
} from "../../results/native-report-parser.js";

const DEFAULT_TIMEOUT_MS =
  30 * 60 * 1000;

const CANCEL_KILL_ESCALATION_MS = 5000;

// Names the selection with the framework's own words (feature, scenarios, tags...).
function describeSelection(
  project: ProjectManifest,
  plan: ExecutionPlan,
): string {
  const vocabulary =
    project.frameworks[0]?.vocabulary ?? {
      container: "Container",
      test: "Test",
      label: "Label",
    };

  switch (plan.selection.type) {
    case "CONTAINER":
      return `the selected ${vocabulary.container.toLowerCase()}`;
    case "TESTS":
      return `only the selected ${vocabulary.test.toLowerCase()}s`;
    case "LABELS":
      return `${vocabulary.test.toLowerCase()}s by ${vocabulary.label.toLowerCase()}`;
    default:
      return "this selection";
  }
}

function reportRoots(
  project: ProjectManifest,
): string[] {
  return [
    project.source.location,
    ...project.buildTools.flatMap(
      (buildTool) =>
        buildTool.outputDirectory
          ? [buildTool.outputDirectory]
          : [],
    ),
  ];
}

function logSystem(
  jobId: string,
  text: string,
): void {
  appendLogEntries(
    jobId,
    [
      {
        stream: "system",
        text,
      },
    ],
  );
}

export class ExecutionService {

  private readonly activeProcesses =
    new Map<string, ProcessHandle>();

  private readonly cancelledJobIds =
    new Set<string>();

  constructor(
    private readonly recipeProviders:
      ExecutionRecipeProvider[],

    private readonly commandAdapters:
      BuildCommandAdapter[],

    private readonly processExecutor:
      ProcessExecutor,

    private readonly resultLinkers:
      TestResultLinker[] = [],
  ) {}

  requestCancellation(
    jobId: string,
  ): boolean {

    const handle =
      this.activeProcesses.get(
        jobId,
      );

    if (!handle) {
      return false;
    }

    this.cancelledJobIds.add(
      jobId,
    );

    logSystem(
      jobId,
      "Cancellation requested; stopping the process.",
    );

    handle.kill("SIGTERM");

    setTimeout(
      () => {
        if (
          this.activeProcesses.has(
            jobId,
          )
        ) {
          handle.kill("SIGKILL");
        }
      },
      CANCEL_KILL_ESCALATION_MS,
    );

    return true;
  }

  /**
   * Checks that the plan's selection will be applied as planned. Returns a
   * `test-selection` readiness check when it will not, or nothing.
   */
  assessSelection(
    project: ProjectManifest,
    plan: ExecutionPlan,
    preferences?:
      ExecutionPreferences,
  ): ReadinessCheck | undefined {

    if (plan.selection.type === "ALL") {
      return undefined;
    }

    if (preferences?.customCommand) {
      return {
        id: "test-selection",
        label: "Test selection",
        status: "WARNING",
        message:
          "This project runs a custom command, which is executed as configured: " +
          "the selected tests are not applied and the command decides what runs.",
      };
    }

    const recipeProvider =
      this.recipeProviders.find(
        (provider) =>
          provider.supports(project),
      );

    if (
      !recipeProvider ||
      recipeProvider.canApplySelection(project, plan)
    ) {
      return undefined;
    }

    const frameworks =
      project.frameworks
        .map((framework) => framework.displayName)
        .join(", ") ||
      "this project";

    return {
      id: "test-selection",
      label: "Test selection",
      status: "BLOCKED",
      message:
        `Qualnexa cannot run ${describeSelection(project, plan)} for ${frameworks} yet, ` +
        "so it would run every test. Select all tests or configure a custom command.",
    };
  }

  createJob(
    project: ProjectManifest,
    plan: ExecutionPlan,
    trigger: ExecutionTrigger,
  ): ExecutionJob {

    const job: ExecutionJob = {
      id:
        randomUUID(),

      planId:
        plan.id,

      projectId:
        project.id,

      projectName:
        project.name,

      frameworks:
        project.frameworks.map(
          (framework) =>
            framework.displayName,
        ),

      environment:
        plan.environment,

      lifecycleStatus:
        "QUEUED",

      selection:
        plan.selection,

      plannedTestCount:
        plan.testCount,

      status:
        "QUEUED",

      trigger,

      artifacts:
        [],
    };

    logSystem(
      job.id,
      `Queued (trigger ${trigger}).`,
    );

    saveExecutionJob(job);

    return job;
  }

  async run(
    job: ExecutionJob,
    project: ProjectManifest,
    plan: ExecutionPlan,
    preferences?:
      ExecutionPreferences,
  ): Promise<void> {

    let specification:
      ProcessSpecification;

    // Owned by this execution; frameworks without JUnit output by default
    // are asked to write their report here.
    const reportsDirectory =
      reportsDirectoryFor(job.id);

    try {
      await mkdir(
        reportsDirectory,
        {
          recursive: true,
        },
      );

      specification =
        await this.buildSpecification(
          project,
          plan,
          reportsDirectory,
          preferences,
        );
    } catch (error) {
      const message =
        describeUnexpectedError(
          error,
          "Unable to prepare execution command.",
        );

      logSystem(
        job.id,
        `Finished: ERROR — ${message}`,
      );

      saveExecutionJob({
        ...job,

        lifecycleStatus:
          "ERROR",

        testResultStatus:
          "NO_RESULTS",

        status:
          "ERROR",

        finishedAt:
          new Date().toISOString(),

        error:
          message,
      });

      return;
    }

    const running: ExecutionJob = {
      ...job,

      lifecycleStatus:
        "RUNNING",

      status:
        "RUNNING",

      startedAt:
        new Date().toISOString(),

      command:
        `${specification.executable} ${specification.arguments.join(" ")}`,
    };

    // Only the command and directory are logged: environment variable
    // values may hold secrets and are applied, never printed.
    logSystem(job.id, `Command: ${running.command}`);
    logSystem(job.id, `Working directory: ${specification.workingDirectory}`);

    const javaHome =
      plan.runtimeSelection?.javaHome;

    if (javaHome) {
      logSystem(job.id, `Java: ${javaHome}`);
    }

    saveExecutionJob(running);

    // Reports already on disk belong to earlier executions.
    const reportBaseline =
      await snapshotReports(
        reportRoots(project),
      ).catch(
        () => undefined,
      );

    const splitter =
      new LogLineSplitter();

    try {
      const result =
        await this.processExecutor.execute(
          specification,
          (chunk) => {
            appendLogEntries(
              job.id,
              splitter.push(
                chunk.stream,
                chunk.text,
              ),
            );
          },

          (handle) => {
            this.activeProcesses.set(
              job.id,
              handle,
            );

            logSystem(job.id, "Process started.");
          },
        );

      appendLogEntries(
        job.id,
        splitter.flush(),
      );

      this.activeProcesses.delete(
        job.id,
      );

      const wasCancelled =
        this.cancelledJobIds.delete(
          job.id,
        );

      const startedAt =
        result.startedAt;

      const finishedAt =
        result.finishedAt;

      const durationMs =
        new Date(finishedAt).getTime() -
        new Date(startedAt).getTime();

      const parsedResult =
        wasCancelled
          ? undefined
          : await parseJunitXmlResults(
              reportRoots(project),
              reportBaseline,
              [reportsDirectory],
            ).catch(
              () => undefined,
            );

      const executionResult =
        parsedResult &&
        linkTestResults(
          parsedResult,
          plan.selectedTests,
          project.frameworks.map(
            (framework) => framework.id,
          ),
          this.resultLinkers,
        );

      const nativeReport =
        wasCancelled
          ? undefined
          : await parseNativeReport(
              project.source.location,
              project.frameworks.map(
                (framework) => framework.id,
              ),
            ).catch(
              () => undefined,
            );

      const artifacts =
        await harvestArtifacts(
          project.source.location,
          artifactsDirectoryFor(
            job.id,
          ),

          project.frameworks.map(
            (framework) =>
              framework.id,
          ),

          project.buildTools[0]?.type,

          {
            reportsDirectory,
            projectName: project.name,
            startedAt: new Date(startedAt),
          },
        ).catch(
          () => [],
        );

      if (result.timedOut && !wasCancelled) {
        logSystem(job.id, "Timeout reached; the process was stopped.");
      }

      logSystem(job.id, `Process exited with code ${result.exitCode}.`);

      logSystem(
        job.id,
        executionResult
          ? `Results: ${executionResult.total} tests, ${executionResult.passed} passed, ${executionResult.failed} failed, ` +
            `${executionResult.skipped} skipped (${executionResult.source}).`
          : "Results: no test reports found.",
      );

      logSystem(job.id, `Artifacts: ${artifacts.length} collected.`);

      const outcome =
        resolveProcessOutcome({
          wasCancelled,

          timedOut:
            result.timedOut,

          timeoutMs:
            specification.timeoutMs ??
            DEFAULT_TIMEOUT_MS,

          exitCode:
            result.exitCode,

          result:
            executionResult,

          plannedTestCount:
            plan.testCount,
        });

      logSystem(
        job.id,
        `Finished: ${outcome.status}${outcome.error ? ` — ${outcome.error}` : ""}`,
      );

      saveExecutionJob({
        ...running,

        status:
          outcome.status,

        startedAt,
        finishedAt,
        durationMs,

        exitCode:
          result.exitCode,

        result:
          executionResult,

        artifacts,

        nativeReport:
          nativeReport
            ? {
                framework:
                  nativeReport.framework,
                reportPath:
                  nativeReport.reportPath,
                featurePath:
                  nativeReport.relativePath ??
                  nativeReport.path,
              }
            : undefined,

        error:
          outcome.error,
      });

      const finished = getExecutionJob(job.id);
      if (finished) emitExecutionFinished(finished);

    } catch (error) {
      this.activeProcesses.delete(
        job.id,
      );

      this.cancelledJobIds.delete(
        job.id,
      );

      const message =
        describeUnexpectedError(
          error,
          "Execution failed unexpectedly.",
        );

      // Keep any output captured before the failure.
      appendLogEntries(
        job.id,
        splitter.flush(),
      );

      logSystem(
        job.id,
        `Finished: ERROR — ${message}`,
      );

      saveExecutionJob({
        ...running,

        lifecycleStatus:
          "ERROR",

        testResultStatus:
          "NO_RESULTS",

        status:
          "ERROR",

        finishedAt:
          new Date().toISOString(),

        error:
          message,
      });

      const failed = getExecutionJob(job.id);
      if (failed) emitExecutionFinished(failed);
    }
  }

  private async buildSpecification(
    project: ProjectManifest,
    plan: ExecutionPlan,
    reportsDirectory: string,
    preferences?:
      ExecutionPreferences,
  ): Promise<ProcessSpecification> {

    let specification:
      ProcessSpecification;

    if (preferences?.customCommand) {
      specification =
        buildCustomCommandSpecification(
          project,
          preferences.customCommand,
        );
    } else {

      const recipeProvider =
        this.recipeProviders.find(
          (provider) =>
            provider.supports(
              project,
            ),
        );

      if (!recipeProvider) {
        throw new Error(
          "No execution recipe is available for this project. " +
          "Configure a custom command for it instead.",
        );
      }

      const invocation =
        await recipeProvider.createInvocation(
          project,
          plan,
          {
            reportsDirectory,
          },
        );

      const commandAdapter =
        this.commandAdapters.find(
          (adapter) =>
            adapter.supports(
              project,
            ),
        );

      if (!commandAdapter) {
        throw new Error(
          "No build command adapter is available for this project.",
        );
      }

      specification =
        commandAdapter.createProcessSpecification(
          project,
          invocation,
        );

      specification.timeoutMs ??=
        DEFAULT_TIMEOUT_MS;
    }

    // Chosen at planning time from the user's pinned JDK or the
    // project's declared Java version (see environment/jdk-selection.ts).
    const javaHome =
      plan.runtimeSelection?.javaHome;

    if (javaHome) {
      specification =
        applyJdkOverride(
          specification,
          javaHome,
        );
    }

    return specification;
  }
}
