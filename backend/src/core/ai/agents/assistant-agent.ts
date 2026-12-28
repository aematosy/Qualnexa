import {
  z,
} from "zod";

import type {
  AgentTool,
} from "../agent-loop.js";

import {
  getExecutionJob,
  listExecutions,
} from "../../execution/execution-store.js";

import {
  listProjects,
} from "../../project/project-store.js";

import {
  buildDashboard,
  periodBounds,
} from "../../analytics/dashboard-analytics.js";

import {
  buildReports,
} from "../../analytics/reports-analytics.js";

import {
  listActiveExecutionJobs,
  listExecutionsCreatedSince,
  listLatestExecutionPerProject,
} from "../../execution/execution-store.js";

import type {
  ExecutionJobStatus,
} from "../../execution/model.js";

import {
  latestAnalyses,
} from "../ai-store.js";

import {
  catalogTestSource,
  logTail,
  requireExecution,
  requireProject,
  testHistory,
} from "./quality-data.js";

import type {
  WorkspaceId,
} from "../../workspaces/workspace.js";

import {
  prepareText,
} from "../redact.js";

const STATUSES = ["QUEUED", "RUNNING", "PASSED", "FAILED", "NO_RESULTS", "ERROR", "CANCELLED", "TIMEOUT"] as const;

function periodOptions(days: number) {
  const allowed = days <= 7 ? 7 : days <= 14 ? 14 : 30;
  return { days: allowed as 7 | 14 | 30, tzOffsetMinutes: 0, now: Date.now() };
}

function objectSchema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

/** Read-only tools over Qualnexa data for the assistant. */
export const ASSISTANT_TOOLS: AgentTool<any>[] = [
  {
    definition: {
      name: "list_projects",
      description: "List the registered test projects with their id, frameworks, number of tests, labels and environments.",
      inputSchema: objectSchema({}),
    },
    input: z.object({}),
    run: async (_input: unknown, workspace: WorkspaceId) => (await listProjects(workspace)).map((project) => ({
      id: project.id,
      name: project.name,
      frameworks: project.frameworks.map((framework) => framework.displayName),
      tests: project.testCatalog.testCount,
      labels: project.testCatalog.labels.slice(0, 40),
      environments: project.environments.map((environment) => environment.id),
    })),
  },
  {
    definition: {
      name: "quality_overview",
      description: "Aggregated quality of a period (7, 14 or 30 days): execution and test pass rates vs previous period, per-project health, most failing tests and unstable tests.",
      inputSchema: objectSchema({ days: { type: "integer", description: "7, 14 or 30" } }),
    },
    input: z.object({ days: z.number().int().positive().max(30).default(14) }),
    run: async ({ days }: { days: number }, workspace: WorkspaceId) => {
      const options = periodOptions(days);
      const dashboard = buildDashboard({
        executions: await listExecutionsCreatedSince(workspace, new Date(periodBounds(options).previousStart).toISOString()),
        latestPerProject: await listLatestExecutionPerProject(workspace),
        active: await listActiveExecutionJobs(workspace),
        projects: await listProjects(workspace),
      }, options);

      return {
        period: dashboard.period,
        kpis: dashboard.kpis,
        previous: dashboard.previous,
        projects: dashboard.projects.map((project) => ({ id: project.projectId, name: project.projectName, executions: project.executions, passRate: project.passRate, last: project.lastExecution?.status })),
        failingTests: dashboard.failingTests.map((test) => ({ name: test.name, project: test.projectName, catalogTestId: test.catalogTestId, failures: test.failures, runs: test.runs, lastExecutionId: test.lastExecutionId })),
        unstableTests: dashboard.flakyTests.map((test) => ({ name: test.name, project: test.projectName, passes: test.passes, failures: test.failures })),
        failureCategories: dashboard.failureCategories,
        active: dashboard.active.map((execution) => ({ id: execution.id, project: execution.projectName, status: execution.status })),
      };
    },
  },
  {
    definition: {
      name: "list_executions",
      description: "Recent executions, newest first, optionally for one project and/or statuses. Each has id, project, status, what ran, environment, test counts and error.",
      inputSchema: objectSchema({
        projectId: { type: "string" },
        statuses: { type: "array", items: { type: "string", enum: [...STATUSES] } },
        limit: { type: "integer", description: "1-30, default 10" },
      }),
    },
    input: z.object({ projectId: z.string().optional(), statuses: z.array(z.enum(STATUSES)).optional(), limit: z.number().int().min(1).max(30).default(10) }),
    run: async ({ projectId, statuses, limit }: { projectId?: string; statuses?: ExecutionJobStatus[]; limit: number }, workspace: WorkspaceId) => {
      const { items } = await listExecutions(workspace, { projectId, statuses }, limit);
      // A deleted project may still have runs; without them, it has to exist.
      if (projectId && items.length === 0) await requireProject(workspace, projectId);
      return items.map((execution) => ({
        id: execution.id,
        project: execution.projectName,
        projectId: execution.projectId,
        status: execution.status,
        createdAt: execution.createdAt,
        selection: execution.selection,
        environment: execution.environment,
        durationMs: execution.durationMs,
        tests: execution.result ? { total: execution.result.total, passed: execution.result.passed, failed: execution.result.failed, skipped: execution.result.skipped } : undefined,
        error: execution.error ? prepareText(execution.error, 300) : undefined,
      }));
    },
  },
  {
    definition: {
      name: "get_execution",
      description: "Details of one execution: status, command, environment, test counts and every failure (test, catalogTestId, category, message).",
      inputSchema: objectSchema({ executionId: { type: "string" } }, ["executionId"]),
    },
    input: z.object({ executionId: z.string().min(1) }),
    run: async ({ executionId }: { executionId: string }, workspace: WorkspaceId) => {
      const job = await requireExecution(workspace, executionId);
      return {
        id: job.id,
        project: job.projectName,
        projectId: job.projectId,
        frameworks: job.frameworks,
        status: job.status,
        environment: job.environment,
        selection: job.selection,
        command: job.command ? prepareText(job.command, 400) : undefined,
        exitCode: job.exitCode,
        durationMs: job.durationMs,
        error: job.error ? prepareText(job.error, 600) : undefined,
        tests: job.result ? { total: job.result.total, passed: job.result.passed, failed: job.result.failed, skipped: job.result.skipped } : undefined,
        failures: (job.result?.failures ?? []).slice(0, 20).map((failure) => ({
          test: failure.testName,
          catalogTestId: job.result?.tests.find((test) => test.id === failure.testId)?.catalogTestId,
          category: failure.category,
          message: prepareText(failure.message, 600),
        })),
      };
    },
  },
  {
    definition: {
      name: "get_test_history",
      description: "Outcomes of one test across the project's recent executions (newest first). Identify the test by catalogTestId or by its name.",
      inputSchema: objectSchema({ projectId: { type: "string" }, catalogTestId: { type: "string" }, name: { type: "string" } }, ["projectId"]),
    },
    input: z.object({ projectId: z.string().min(1), catalogTestId: z.string().optional(), name: z.string().optional() })
      .refine((value) => Boolean(value.catalogTestId || value.name), "catalogTestId or name is required"),
    run: async ({ projectId, catalogTestId, name }: { projectId: string; catalogTestId?: string; name?: string }, workspace: WorkspaceId) => {
      if (catalogTestId) {
        const history = await testHistory(workspace, projectId, { catalogTestId, suite: "", name: name ?? "" }, 20);
        if (history.length === 0) await requireProject(workspace, projectId);
        return history;
      }

      // By name: find the first stored result whose name contains it.
      const needle = (name ?? "").toLowerCase();
      for (const execution of (await listExecutions(workspace, { projectId }, 60)).items) {
        const match = (await getExecutionJob(workspace, execution.id))?.result?.tests.find((test) => test.name.toLowerCase().includes(needle));
        if (match) return { test: match.name, history: await testHistory(workspace, projectId, match, 20) };
      }
      await requireProject(workspace, projectId);
      return { test: name, history: [] };
    },
  },
  {
    definition: {
      name: "get_test_source",
      description: "Source of a catalog test (Gherkin scenario, Playwright test() block or pytest function).",
      inputSchema: objectSchema({ projectId: { type: "string" }, catalogTestId: { type: "string" } }, ["projectId", "catalogTestId"]),
    },
    input: z.object({ projectId: z.string().min(1), catalogTestId: z.string().min(1) }),
    run: async ({ projectId, catalogTestId }: { projectId: string; catalogTestId: string }, workspace: WorkspaceId) => catalogTestSource(workspace, projectId, catalogTestId),
  },
  {
    definition: {
      name: "get_execution_logs",
      description: "The last lines of an execution's log (stdout, stderr and Qualnexa system lines), secrets redacted.",
      inputSchema: objectSchema({ executionId: { type: "string" }, lines: { type: "integer", description: "10-200, default 80" } }, ["executionId"]),
    },
    input: z.object({ executionId: z.string().min(1), lines: z.number().int().min(10).max(200).default(80) }),
    run: async ({ executionId, lines }: { executionId: string; lines: number }, workspace: WorkspaceId) => {
      await requireExecution(workspace, executionId);
      return (await logTail(executionId, lines)).join("\n");
    },
  },
  {
    definition: {
      name: "search_failures",
      description: "Failures of a period grouped by cause (message pattern), optionally filtered by text in the message or test names.",
      inputSchema: objectSchema({ days: { type: "integer" }, query: { type: "string" } }),
    },
    input: z.object({ days: z.number().int().positive().max(30).default(14), query: z.string().optional() }),
    run: async ({ days, query }: { days: number; query?: string }, workspace: WorkspaceId) => {
      const options = periodOptions(days);
      const reports = buildReports(
        await listExecutionsCreatedSince(workspace, new Date(periodBounds(options).start).toISOString()),
        [],
        {},
        options,
      );
      const needle = query?.toLowerCase();
      return reports.failureClusters
        .filter((cluster) => !needle || cluster.sampleMessage.toLowerCase().includes(needle) || cluster.tests.some((test) => test.name.toLowerCase().includes(needle)))
        .map((cluster) => ({ ...cluster, sampleMessage: prepareText(cluster.sampleMessage, 300) }));
    },
  },
  {
    definition: {
      name: "get_ai_triage",
      description: "The latest saved AI triage of an execution, if one was run (verdicts, root causes, fixes).",
      inputSchema: objectSchema({ executionId: { type: "string" } }, ["executionId"]),
    },
    input: z.object({ executionId: z.string().min(1) }),
    run: async ({ executionId }: { executionId: string }, workspace: WorkspaceId) => {
      await requireExecution(workspace, executionId);
      const [analysis] = await latestAnalyses(workspace, "execution", [executionId]);
      return analysis?.status === "COMPLETED" ? analysis.result : { message: "No completed AI triage for this execution." };
    },
  },
];

export const ASSISTANT_SYSTEM = `You are "Ask Qualnexa", the QA analyst assistant of Qualnexa, a platform that runs and analyzes automated tests of many frameworks (Karate, Serenity/Cucumber, Playwright, Pytest, JUnit, custom commands).
Use the tools to look up real data before answering: projects, quality overview, executions, failures, test history, test source, logs and saved AI triage. All tools are read-only.
Rules:
- Never invent executions, tests, numbers or causes; if the data does not show it, say so.
- Cite what you used: project and test names, execution ids (first 8 characters are enough), dates.
- Distinguish facts (from the data) from hypotheses (label them as such).
- Answer in the user's language, concisely, in Markdown (short paragraphs, bullet lists, small tables when comparing).
- When useful, end with 1-3 concrete next steps.`;
