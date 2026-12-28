import type {
  ExecutionJob,
  ExecutionTestResult,
} from "../../execution/model.js";

import {
  getExecutionJob,
  listExecutions,
  listProjectExecutionsSince,
} from "../../execution/execution-store.js";

import {
  buildTestHistory,
} from "../../analytics/test-history.js";

import {
  testKeyOf,
} from "../../analytics/test-identity.js";

import {
  readLastLogEntries,
} from "../../execution/execution-log-store.js";

import {
  getProject,
} from "../../project/project-store.js";

import {
  readTestSource,
} from "../../../adapters/source/test-source-reader.js";

import {
  failureSignature,
} from "../../analytics/reports-analytics.js";

import type {
  WorkspaceId,
} from "../../workspaces/workspace.js";

import {
  NotInSpaceError,
  ToolError,
} from "../agent-loop.js";

import {
  prepareText,
} from "../redact.js";

/**
 * Read-only views of Qualnexa data shaped for AI agents: compact, redacted
 * and bounded, built only from stored executions, logs and project sources.
 */

export const LIMITS = {
  failures: 12,
  message: 1_500,
  stacktrace: 4_000,
  sourceLines: 120,
  history: 10,
  logLines: 120,
  logLineLength: 300,
};

export interface TestHistoryEntry {
  executionId: string;
  createdAt: string;
  status: ExecutionTestResult["status"];
  durationMs?: number | undefined;
  message?: string | undefined;
  environment?: string | undefined;
  branch?: string | undefined;
}

/** Outcomes of one test across the project's recent executions (90 days), newest first. */
export async function testHistory(
  workspace: WorkspaceId,
  projectId: string,
  test: Pick<ExecutionTestResult, "catalogTestId" | "suite" | "name">,
  limit = LIMITS.history,
  excludeExecutionId?: string,
): Promise<TestHistoryEntry[]> {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  return buildTestHistory(await listProjectExecutionsSince(workspace, projectId, since), testKeyOf(test)).entries
    .filter((entry) => entry.executionId !== excludeExecutionId)
    .slice(0, limit)
    .map((entry) => ({
      executionId: entry.executionId,
      createdAt: entry.at,
      status: entry.status,
      durationMs: entry.durationMs,
      message: entry.message ? prepareText(entry.message, 200) : undefined,
      environment: entry.environment,
      branch: entry.branch,
    }));
}

/** Last log lines of an execution, redacted and shortened. */
export async function logTail(executionId: string, lines = LIMITS.logLines): Promise<string[]> {
  return (await readLastLogEntries(executionId, lines)).map((entry) =>
    `${entry.stream === "system" ? "[qualnexa] " : entry.stream === "stderr" ? "[stderr] " : ""}${prepareText(entry.text, LIMITS.logLineLength)}`,
  );
}

async function sourceOf(projectLocation: string | undefined, catalogTestId: string | undefined, projectTests: { id: string; path: string; line?: number | undefined }[]): Promise<string | undefined> {
  const test = catalogTestId ? projectTests.find((candidate) => candidate.id === catalogTestId) : undefined;

  if (!projectLocation || !test) {
    return undefined;
  }

  try {
    const source = await readTestSource(projectLocation, test);
    const lines = source.code.split("\n").slice(0, LIMITS.sourceLines);
    const background = source.background ? `${source.background.code}\n\n` : "";
    return prepareText(`${source.path}:${source.startLine}\n${background}${lines.join("\n")}`, 8_000);
  } catch {
    return undefined;
  }
}

export interface ExecutionContext {
  execution: {
    id: string;
    project: string;
    frameworks: string[];
    status: string;
    environment?: string | undefined;
    selection?: unknown;
    command?: string | undefined;
    exitCode?: number | undefined;
    durationMs?: number | undefined;
    error?: string | undefined;
    tests?: { total: number; passed: number; failed: number; skipped: number } | undefined;
  };
  failures: {
    test: string;
    suite: string;
    catalogTestId?: string | undefined;
    category: string;
    occurrences: number;
    message: string;
    stacktrace?: string | undefined;
    source?: string | undefined;
    history: TestHistoryEntry[];
  }[];
  omittedFailures: number;
  logTail: string[];
}

/** Everything the triage agent needs about one execution. */
export async function executionContext(workspace: WorkspaceId, job: ExecutionJob): Promise<ExecutionContext> {
  const project = await getProject(workspace, job.projectId);
  const projectTests = project?.testCatalog.containers.flatMap((container) => container.tests) ?? [];
  const failures = job.result?.failures ?? [];

  // Same cause on many tests counts once, with its number of occurrences.
  const groups = new Map<string, { failure: (typeof failures)[number]; occurrences: number }>();
  for (const failure of failures) {
    const key = `${failure.testId}|${failureSignature(failure.message)}`;
    const group = groups.get(key);
    if (group) group.occurrences += 1;
    else groups.set(key, { failure, occurrences: 1 });
  }

  const selected = [...groups.values()].slice(0, LIMITS.failures);

  return {
    execution: {
      id: job.id,
      project: job.projectName,
      frameworks: job.frameworks,
      status: job.status,
      environment: job.environment,
      selection: job.selection,
      command: job.command ? prepareText(job.command, 600) : undefined,
      exitCode: job.exitCode,
      durationMs: job.durationMs,
      error: job.error ? prepareText(job.error, 1_000) : undefined,
      tests: job.result
        ? { total: job.result.total, passed: job.result.passed, failed: job.result.failed, skipped: job.result.skipped }
        : undefined,
    },
    failures: await Promise.all(selected.map(async ({ failure, occurrences }) => {
      const test = job.result?.tests.find((candidate) => candidate.id === failure.testId);
      const identity = { catalogTestId: test?.catalogTestId, suite: failure.suite, name: failure.testName };

      return {
        test: failure.testName,
        suite: failure.suite,
        catalogTestId: test?.catalogTestId,
        category: failure.category,
        occurrences,
        message: prepareText(failure.message, LIMITS.message),
        stacktrace: failure.stacktrace ? prepareText(failure.stacktrace, LIMITS.stacktrace) : undefined,
        source: await sourceOf(project?.source.location, test?.catalogTestId, projectTests),
        history: await testHistory(workspace, job.projectId, identity, LIMITS.history, job.id),
      };
    })),
    omittedFailures: Math.max(0, groups.size - selected.length),
    logTail: await logTail(job.id),
  };
}

export async function requireExecution(workspace: WorkspaceId, executionId: string): Promise<ExecutionJob> {
  const job = await getExecutionJob(workspace, executionId);

  if (!job) {
    throw new NotInSpaceError(`Execution not found: ${executionId}`);
  }

  return job;
}

const CANDIDATES = 10;

/** The last run that passed before this one: with the same tests if there is one, else the newest. */
export async function lastPassed(workspace: WorkspaceId, job: ExecutionJob): Promise<ExecutionJob | undefined> {
  const before = job.startedAt ?? job.finishedAt ?? new Date().toISOString();
  const failing = new Set((job.result?.tests ?? []).filter((test) => test.status === "FAILED").map(testKeyOf));
  const passed = (await listExecutions(workspace, { projectId: job.projectId, statuses: ["PASSED"] }, 30)).items
    .filter((item) => item.id !== job.id && item.createdAt < before).slice(0, CANDIDATES);
  let newest: ExecutionJob | undefined;
  for (const { id } of passed) {
    const candidate = await getExecutionJob(workspace, id);
    newest ??= candidate;
    if (candidate?.result?.tests.some((test) => failing.has(testKeyOf(test)))) return candidate;
  }
  return newest;
}

export async function requireProject(workspace: WorkspaceId, projectId: string) {
  const project = await getProject(workspace, projectId);
  if (!project) throw new NotInSpaceError(`Project not found: ${projectId}`);
  return project;
}

/** Source of a catalog test of a project (redacted), for the assistant. */
export async function catalogTestSource(workspace: WorkspaceId, projectId: string, testId: string): Promise<string> {
  const project = await requireProject(workspace, projectId);

  const tests = project.testCatalog.containers.flatMap((container) => container.tests);
  const source = await sourceOf(project.source.location, testId, tests);

  if (!source) {
    throw new ToolError(`No source available for test ${testId}.`);
  }

  return source;
}
