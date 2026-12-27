import { randomUUID } from "node:crypto";

import type { Role } from "../accounts/account-store.js";
import { closeExecution } from "../execution/close-execution.js";
import { appendLogEntries } from "../execution/execution-log-store.js";
import { getExecutionJobOfAnySpace, getLiveExecutionJob, isActiveStatus, listActiveExecutionJobsOfAnySpace, saveExecutionJob } from "../execution/execution-store.js";
import type { ExecutionJob, ExecutionPlan, ExecutionRequest, ReadinessCheck } from "../execution/model.js";
import type { RemoteExecutor } from "../execution/remote-executor.js";
import type { GitHubLink, ProjectManifest } from "../project/model.js";
import { workspaceOfProject } from "../project/project-store.js";
import { effectiveEnv } from "../settings/settings-store.js";
import type { WorkspaceId } from "../workspaces/workspace.js";
import { GitHubClient, GitHubError } from "./github-client.js";
import { describeWorkflow, workflowValues, type WorkflowDescription } from "./workflow-file.js";

const FOLLOW_MS = 10_000;
/** The results are sent before GitHub closes the run: a moment is enough. */
const GRACE_MS = 20_000;
const MAX_REFUSALS = 3;

export class GitHubNotConfiguredError extends Error {
  constructor() {
    super("The key of GitHub is missing. An administrator of your space saves it in Settings → GitHub.");
  }
}

/** With the key of that space. */
export async function gitHubClient(workspace: WorkspaceId): Promise<GitHubClient> {
  const token = (await effectiveEnv(workspace)).QUALNEXA_GITHUB_TOKEN;
  if (!token) throw new GitHubNotConfiguredError();
  return new GitHubClient(token);
}

const clientOf = async (projectId: string) => gitHubClient(await workspaceOfProject(projectId));

/** The GitHub Actions run that a publication says it comes from. */
export function gitHubRunOf(origin: { pipelineUrl?: string | undefined; externalId?: string | undefined }): number | undefined {
  const id = /\/actions\/runs\/(\d+)/.exec(origin.pipelineUrl ?? "")?.[1] ?? /^github-(\d+)-/.exec(origin.externalId ?? "")?.[1];
  return id ? Number(id) : undefined;
}

/**
 * Starts the workflow of a project in GitHub Actions and follows it. The
 * results arrive as in any other publication (see IngestionService), which
 * completes the execution created here.
 */
export class GitHubRunService implements RemoteExecutor {
  private readonly startedPlans = new Map<string, Promise<ExecutionJob>>();
  private readonly endedAt = new Map<string, number>();
  private readonly refusals = new Map<string, number>();
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(private readonly followMs = FOLLOW_MS, private readonly graceMs = GRACE_MS) {}

  mayRun(project: ProjectManifest, role: Role | undefined): boolean {
    return role === "ADMIN" || (role !== undefined && project.github?.membersCanRun === true);
  }

  async describe(workspace: WorkspaceId, link: Pick<GitHubLink, "repository" | "workflow" | "branch">): Promise<WorkflowDescription> {
    return describeWorkflow(await (await gitHubClient(workspace)).workflowSource(link.repository, link.workflow, link.branch));
  }

  async plan(project: ProjectManifest, request: ExecutionRequest): Promise<ExecutionPlan> {
    const link = linkOf(project);
    const readiness: ReadinessCheck[] = [];
    let values: Record<string, string> = {};

    try {
      const workflow = await this.describe(await workspaceOfProject(project.id), link);
      const checked = workflowValues(workflow.inputs, request.parameters ?? {});
      values = checked.values;
      readiness.push(workflow.runnable
        ? { id: "github", label: "GitHub", status: "PASS", message: `${link.repository} · ${link.workflow} · ${link.branch}` }
        : { id: "github", label: "GitHub", status: "BLOCKED", message: `${link.workflow} cannot be started by hand: add workflow_dispatch to its triggers.` });
      if (checked.problems.length > 0) readiness.push({ id: "inputs", label: "Values", status: "BLOCKED", message: checked.problems.join(" ") });
      readiness.push(workflow.publishes
        ? { id: "results", label: "Results", status: "PASS", message: "The workflow sends its results to Qualnexa." }
        : { id: "results", label: "Results", status: "WARNING", message: "The workflow does not seem to send its results here. The steps are in Integrations." });
    } catch (error) {
      if (!(error instanceof GitHubError || error instanceof GitHubNotConfiguredError)) throw error;
      readiness.push({ id: "github", label: "GitHub", status: "BLOCKED", message: error.message });
    }

    return {
      id: randomUUID(), projectId: project.id, projectName: project.name, selection: { type: "ALL" }, parameters: values,
      environment: values.environment, selectedTests: [], containerCount: 0, testCount: 0,
      frameworks: [], runtimes: [], buildTools: [], readiness,
      status: readiness.some((check) => check.status === "BLOCKED") ? "BLOCKED" : "READY",
    };
  }

  async start(project: ProjectManifest, plan: ExecutionPlan): Promise<{ job: ExecutionJob; created: boolean }> {
    const earlier = this.startedPlans.get(plan.id);
    if (earlier) {
      const job = await earlier;
      return { job: await getExecutionJobOfAnySpace(job.id) ?? job, created: false };
    }
    const creating = this.dispatch(project, plan);
    this.startedPlans.set(plan.id, creating);
    try {
      return { job: await creating, created: true };
    } catch (error) {
      this.startedPlans.delete(plan.id);
      throw error;
    }
  }

  private async dispatch(project: ProjectManifest, plan: ExecutionPlan): Promise<ExecutionJob> {
    const link = linkOf(project);
    const client = await clientOf(project.id);
    const inputs = Object.fromEntries(Object.entries(plan.parameters ?? {}).map(([name, value]) => [name, String(value)]));

    const job = await saveExecutionJob({
      id: randomUUID(), planId: plan.id, projectId: project.id, projectName: project.name,
      frameworks: project.frameworks.map((framework) => framework.displayName), environment: plan.environment,
      lifecycleStatus: "QUEUED", status: "QUEUED", trigger: "MANUAL", artifacts: [],
      ci: { provider: "github", branch: link.branch },
    });

    try {
      const { runId, url } = await client.dispatch(link.repository, link.workflow, link.branch, inputs);
      const names = Object.keys(inputs);
      appendLogEntries(job.id, [
        { stream: "system", text: `Started ${link.workflow} of ${link.repository} (${link.branch}) in GitHub Actions.` },
        // A value may be private: it stays in GitHub.
        ...(names.length > 0 ? [{ stream: "system" as const, text: `Values given: ${names.join(", ")}.` }] : []),
        { stream: "system", text: `Its output: ${url}` },
      ]);
      const sent = await saveExecutionJob({ ...job, ci: { ...job.ci, provider: "github", pipelineUrl: url }, github: { repository: link.repository, runId } });
      this.follow();
      return sent;
    } catch (error) {
      if (!(error instanceof GitHubError)) throw error;
      return closeExecution(job, "ERROR", `GitHub did not start it. ${error.message}`);
    }
  }

  async cancel(job: ExecutionJob): Promise<void> {
    if (!job.github) return;
    await (await clientOf(job.projectId)).cancel(job.github.repository, job.github.runId);
    appendLogEntries(job.id, [{ stream: "system", text: "Cancellation requested to GitHub." }]);
    this.follow();
  }

  /** Follows what is running in GitHub, also what was running before a restart. Asks nothing when there is nothing. */
  follow(): void {
    if (this.timer || this.stopped || !listActiveExecutionJobsOfAnySpace().some((job) => job.github)) return;
    this.timer = setTimeout(() => {
      void this.check().finally(() => {
        this.timer = undefined;
        this.follow();
      });
    }, this.followMs);
    this.timer.unref();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private async check(): Promise<void> {
    for (const { id, projectId, github } of listActiveExecutionJobsOfAnySpace()) {
      if (!github) continue;
      try {
        const run = await (await clientOf(projectId)).run(github.repository, github.runId);
        this.refusals.delete(id);
        await this.apply(id, run);
      } catch (error) {
        const refused = error instanceof GitHubNotConfiguredError || (error instanceof GitHubError && !error.temporary);
        // Anything else (GitHub or the database do not answer) is tried again.
        if (!refused) continue;
        const times = (this.refusals.get(id) ?? 0) + 1;
        this.refusals.set(id, times);
        if (times >= MAX_REFUSALS) await this.end(id, "ERROR", `The run cannot be followed any more. ${error.message}`).catch(() => undefined);
      }
    }
  }

  private async apply(id: string, run: { status: string; conclusion: string | null; number: string; startedAt: string | undefined }): Promise<void> {
    const job = getLiveExecutionJob(id);
    if (!job || !isActiveStatus(job.status)) return;

    if (run.status === "completed") {
      if (run.conclusion === "cancelled") return this.end(id, "CANCELLED", "The run was cancelled in GitHub.");
      const ended = this.endedAt.get(id) ?? Date.now();
      this.endedAt.set(id, ended);
      if (Date.now() - ended < this.graceMs) return;
      return this.end(id, "ERROR", run.conclusion === "success"
        ? "GitHub finished, but the workflow sent no results. Add the steps of Integrations to it."
        : `GitHub finished with "${run.conclusion ?? "unknown"}" and sent no results. Its output says why.`);
    }

    if (run.status === "in_progress" && job.status === "QUEUED") {
      appendLogEntries(id, [{ stream: "system", text: `GitHub is running it (build ${run.number}).` }]);
      await saveExecutionJob({ ...job, status: "RUNNING", startedAt: run.startedAt ?? new Date().toISOString(), ci: { ...job.ci, provider: "github", buildNumber: run.number } });
    }
  }

  private async end(id: string, status: "CANCELLED" | "ERROR", error: string): Promise<void> {
    this.endedAt.delete(id);
    this.refusals.delete(id);
    const job = getLiveExecutionJob(id);
    if (job && isActiveStatus(job.status)) await closeExecution(job, status, error);
  }
}

function linkOf(project: ProjectManifest): GitHubLink {
  if (!project.github) throw new Error("This project is not connected to a workflow of GitHub.");
  return project.github;
}
