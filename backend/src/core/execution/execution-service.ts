import { withToolVersions } from "../project/tool-versions.js";
import {
  isHosted,
} from "../../config/hosted.js";

import {
  emitExecutionFinished,
} from "./execution-events.js";

import {
  randomUUID,
} from "node:crypto";

import {
  delimiter,
} from "node:path";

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
  EnvironmentPreparer,
  ExecutionRecipeProvider,
  PreparedEnvironment,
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
  getExecutionJobOfAnySpace,
  getLiveExecutionJob,
  isActiveStatus,
  saveExecutionJob,
} from "./execution-store.js";

import {
  DEFAULT_TIMEOUT_MS,
  KILL_ESCALATION_MS,
  maxConcurrentExecutions,
} from "./execution-limits.js";

import {
  ExecutionQueue,
} from "./execution-queue.js";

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
  snapshotArtifacts,
} from "../../results/artifact-harvester.js";

import {
  linkTestResults,
} from "./result-linking.js";

import type {
  FileSnapshot,
} from "../../results/file-snapshot.js";

import {
  parseJunitXmlResults,
  snapshotReports,
} from "../../results/junit-xml-results-parser.js";

import {
  parseNativeReport,
} from "../../results/native-report-parser.js";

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

/** The command with the prepared tools before those of the computer. */
function applyEnvironment(
  specification: ProcessSpecification,
  prepared: PreparedEnvironment[],
  ownCommand: boolean,
): ProcessSpecification {
  const path = prepared.flatMap((item) => item.path ?? []);
  const executable = prepared.map((item) => item.executable).find(Boolean);
  const environment = { ...specification.environment, ...Object.assign({}, ...prepared.map((item) => item.variables ?? {})) as Record<string, string> };
  if (path.length > 0) environment.PATH = [...path, environment.PATH ?? process.env.PATH ?? ""].join(delimiter);
  // What the user wrote is not replaced.
  return { ...specification, environment, executable: ownCommand && executable ? executable : specification.executable };
}

export class ExecutionService {

  private readonly activeProcesses =
    new Map<string, ProcessHandle>();

  private readonly cancelledJobIds =
    new Set<string>();

  /** Executions whose tools are being prepared. */
  private readonly preparing =
    new Map<string, AbortController>();

  /** Plan id → its execution: a plan is executed once. */
  private readonly startedPlans =
    new Map<string, Promise<ExecutionJob>>();

  private readonly queue =
    new ExecutionQueue(
      () => this.concurrencyLimit(),
    );

  constructor(
    private readonly recipeProviders:
      ExecutionRecipeProvider[],

    private readonly commandAdapters:
      BuildCommandAdapter[],

    private readonly processExecutor:
      ProcessExecutor,

    private readonly resultLinkers:
      TestResultLinker[] = [],

    private readonly concurrencyLimit:
      () => number = maxConcurrentExecutions,

    private readonly preparers:
      EnvironmentPreparer[] = [],
  ) {}

  /**
   * Creates the plan's execution and queues it. Asking again for the same
   * plan returns the execution it already has instead of a second one.
   */
  async start(
    project: ProjectManifest,
    plan: ExecutionPlan,
    trigger: ExecutionTrigger,
    preferences?:
      ExecutionPreferences,
  ): Promise<{ job: ExecutionJob; created: boolean }> {

    // Whoever asks: a published Qualnexa starts no processes.
    if (isHosted()) throw new Error("A published Qualnexa does not run projects.");

    const earlier =
      this.startedPlans.get(plan.id);

    if (earlier) {
      const created = await earlier;

      return {
        job: await getExecutionJobOfAnySpace(created.id) ?? created,
        created: false,
      };
    }

    const creating =
      this.createJob(
        project,
        plan,
        trigger,
      );

    // Noted before waiting: a second request may arrive meanwhile.
    this.startedPlans.set(
      plan.id,
      creating,
    );

    let job: ExecutionJob;

    try {
      job = await creating;
    } catch (error) {
      this.startedPlans.delete(plan.id);
      throw error;
    }

    const startedNow =
      this.queue.add(
        job.id,
        reportRoots(project),
        () => this.run(job, project, plan, preferences),
      );

    if (!startedNow) {
      logSystem(
        job.id,
        "Waiting for its turn: " +
        `up to ${this.concurrencyLimit()} execution(s) run at once, and only one per project folder.`,
      );
    }

    return {
      job,
      created: true,
    };
  }

  /** Returns false when the execution is not waiting nor running here. */
  async requestCancellation(
    jobId: string,
  ): Promise<boolean> {

    const waiting =
      this.queue.remove(jobId)
        ? getLiveExecutionJob(jobId)
        : undefined;

    if (waiting) {
      await this.finishCancelled(waiting);
      return true;
    }

    const handle =
      this.activeProcesses.get(
        jobId,
      );

    // Not here, or already ended and only waiting to be stored.
    const live = getLiveExecutionJob(jobId);

    if (!handle && (!this.queue.isActive(jobId) || !live || !isActiveStatus(live.status))) {
      return false;
    }

    this.cancelledJobIds.add(
      jobId,
    );

    logSystem(
      jobId,
      "Cancellation requested; stopping the process.",
    );

    this.preparing.get(jobId)?.abort();

    // Without a process yet, run() stops as soon as it sees the request.
    if (handle) {
      this.stopProcess(jobId, handle);
    }

    return true;
  }

  private stopProcess(
    jobId: string,
    handle: ProcessHandle,
  ): void {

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
      KILL_ESCALATION_MS,
    );
  }

  private async finish(
    job: ExecutionJob,
  ): Promise<void> {
    this.cancelledJobIds.delete(job.id);
    emitExecutionFinished(await saveExecutionJob(job));
  }

  /** Ends an execution cancelled before its process started. */
  private async finishCancelled(
    job: ExecutionJob,
  ): Promise<void> {
    const error = "Execution was stopped by the user before it started.";

    logSystem(
      job.id,
      `Finished: CANCELLED — ${error}`,
    );

    await this.finish({
      ...job,

      status:
        "CANCELLED",

      finishedAt:
        new Date().toISOString(),

      error,
    });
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

  async createJob(
    project: ProjectManifest,
    plan: ExecutionPlan,
    trigger: ExecutionTrigger,
  ): Promise<ExecutionJob> {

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

      toolVersions:
        plan.toolVersions,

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

    await saveExecutionJob(job);

    return job;
  }

  private async run(
    job: ExecutionJob,
    project: ProjectManifest,
    plan: ExecutionPlan,
    preferences?:
      ExecutionPreferences,
  ): Promise<void> {

    let specification:
      ProcessSpecification;

    // Getting the tools may take minutes: it already counts as running.
    if (this.preparers.length > 0) {
      job =
        await saveExecutionJob({
          ...job,
          lifecycleStatus:
            "RUNNING",
          status:
            "RUNNING",
          startedAt:
            new Date().toISOString(),
        });
    }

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

      const prepared =
        await this.prepareEnvironment(
          job.id,
          project,
          plan,
          preferences,
        );

      specification =
        applyEnvironment(
          await this.buildSpecification(
            project,
            plan,
            reportsDirectory,
            preferences,
          ),
          prepared,
          !preferences?.customCommand,
        );
    } catch (error) {
      if (this.cancelledJobIds.has(job.id)) {
        await this.finishCancelled(job);
        return;
      }

      const message =
        describeUnexpectedError(
          error,
          "Unable to prepare execution command.",
        );

      logSystem(
        job.id,
        `Finished: ERROR — ${message}`,
      );

      await this.finish({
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
      specification.environment.JAVA_HOME;

    if (javaHome) {
      logSystem(job.id, `Java: ${javaHome}`);
    }

    await saveExecutionJob(running);

    const splitter =
      new LogLineSplitter();

    const frameworkIds =
      project.frameworks.map(
        (framework) => framework.id,
      );

    const buildToolType =
      project.buildTools[0]?.type;

    try {
      // Reports already on disk belong to earlier executions.
      const baseline: FileSnapshot =
        new Map([
          ...await snapshotReports(
            reportRoots(project),
          ),
          ...await snapshotArtifacts(
            project.source.location,
            frameworkIds,
            buildToolType,
          ),
        ]);

      if (this.cancelledJobIds.has(job.id)) {
        await this.finishCancelled(running);
        return;
      }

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

            // Cancelled while it was starting.
            if (this.cancelledJobIds.has(job.id)) {
              this.stopProcess(job.id, handle);
            }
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

      const unreadableReports: string[] = [];

      const parsedResult =
        wasCancelled
          ? undefined
          : await parseJunitXmlResults(
              reportRoots(project),
              baseline,
              [reportsDirectory],
              (file, reason) => {
                unreadableReports.push(file);
                logSystem(job.id, `Damaged result file ${file}: ${reason}.`);
              },
            );

      const executionResult =
        parsedResult &&
        linkTestResults(
          parsedResult,
          plan.selectedTests,
          frameworkIds,
          this.resultLinkers,
        );

      const nativeReport =
        wasCancelled
          ? undefined
          : await parseNativeReport(
              project.source.location,
              frameworkIds,
              baseline,
            ).catch(
              () => undefined,
            );

      const artifacts =
        await harvestArtifacts(
          project.source.location,
          artifactsDirectoryFor(
            job.id,
          ),

          frameworkIds,

          buildToolType,

          {
            baseline,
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
          : unreadableReports.length > 0
            ? "Results: no test report could be read."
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

          unreadableReports,
        });

      logSystem(
        job.id,
        `Finished: ${outcome.status}${outcome.error ? ` — ${outcome.error}` : ""}`,
      );

      await this.finish({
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

    } catch (error) {
      this.activeProcesses.delete(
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

      await this.finish({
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
    }
  }

  /** Gets what the project needs and this computer lacks, before its command. */
  private async prepareEnvironment(
    jobId: string,
    project: ProjectManifest,
    plan: ExecutionPlan,
    preferences?: ExecutionPreferences,
  ): Promise<PreparedEnvironment[]> {
    const controller = new AbortController();
    this.preparing.set(jobId, controller);
    if (this.cancelledJobIds.has(jobId)) controller.abort();
    const prepared: PreparedEnvironment[] = [];

    try {
      for (const preparer of this.preparers) {
        controller.signal.throwIfAborted();
        const environment = await preparer.prepare(withToolVersions(project, plan.toolVersions), plan, {
          log: (text) => logSystem(jobId, text),
          signal: controller.signal,
          customCommand: Boolean(preferences?.customCommand),
          run: (step) => this.runStep(jobId, step, controller.signal),
        });
        if (environment) prepared.push(environment);
      }
      return prepared;
    } finally {
      this.preparing.delete(jobId);
    }
  }

  private async runStep(jobId: string, step: ProcessSpecification, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const splitter = new LogLineSplitter();
    const name = `${step.executable.split(/[\\/]/).at(-1)} ${step.arguments.join(" ")}`;
    logSystem(jobId, `Preparing: ${name}`);
    try {
      const { exitCode, timedOut } = await this.processExecutor.execute(
        { timeoutMs: DEFAULT_TIMEOUT_MS, ...step },
        (chunk) => { appendLogEntries(jobId, splitter.push(chunk.stream, chunk.text)); },
        (handle) => {
          this.activeProcesses.set(jobId, handle);
          if (signal.aborted) this.stopProcess(jobId, handle);
        },
      );
      if (timedOut || exitCode !== 0) throw new Error(`The project could not be prepared: "${name}" ${timedOut ? "took too long" : `failed with code ${exitCode}`}. The log says why.`);
    } finally {
      this.activeProcesses.delete(jobId);
      appendLogEntries(jobId, splitter.flush());
    }
    signal.throwIfAborted();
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
