import { z } from "zod";

import { sharedAnalytics } from "../../analytics/analytics-cache.js";
import { periodBounds } from "../../analytics/dashboard-analytics.js";
import { compareRuns, ENOUGH_RUNS, findFlakyTests, findSlowTests, type FlakyTest, type SlowTest } from "../../analytics/run-insights.js";
import { listProjectExecutionsSince } from "../../execution/execution-store.js";
import type { ExecutionJob } from "../../execution/model.js";
import type { WorkspaceId } from "../../workspaces/workspace.js";
import { ToolError, type AgentTool } from "../agent-loop.js";
import { prepareText } from "../redact.js";
import { lastPassed, requireExecution, requireProject } from "./quality-data.js";
import { objectSchema, periodOptions } from "./tool-input.js";

/** Answers that would need to read many runs: Qualnexa calculates them, not the model. */

const MOST = 25;

const sideOf = (job: ExecutionJob) => ({
  id: job.id, status: job.status, startedAt: job.startedAt, environment: job.environment, branch: job.ci?.branch, commit: job.ci?.commit?.slice(0, 12), selection: job.selection, durationMs: job.durationMs,
  tests: job.result ? { total: job.result.total, passed: job.result.passed, failed: job.result.failed, skipped: job.result.skipped } : undefined,
});

function withResults(job: ExecutionJob): ExecutionJob {
  if (!job.result?.tests.length) throw new ToolError(`This run has no test results to compare: ${job.id}`);
  return job;
}

const PERIOD = { projectId: { type: "string", description: "Only this project; without it, all" }, days: { type: "integer", description: "7, 14 or 30 (default)" } };
const periodInput = z.object({ projectId: z.string().min(1).optional(), days: z.number().int().positive().max(30).default(30) });
type PeriodInput = z.infer<typeof periodInput>;

/** They read whole periods: one at a time, and once for everyone of the space who asks the same. */
async function ofPeriod<T>(name: string, { projectId, days }: PeriodInput, workspace: WorkspaceId, periods: 1 | 2, calculate: (executions: Awaited<ReturnType<typeof listProjectExecutionsSince>>, start: number) => T) {
  if (projectId) await requireProject(workspace, projectId);
  const options = periodOptions(days);
  const bounds = periodBounds(options);
  const json = await sharedAnalytics(workspace, `${name} ${options.days} ${projectId ?? ""}`, async () => ({
    period: { days: options.days, from: bounds.from, to: bounds.to },
    ...calculate(await listProjectExecutionsSince(workspace, projectId, new Date(periods === 2 ? bounds.previousStart : bounds.start).toISOString()), bounds.start),
  }));
  return JSON.parse(json) as T & { period: { days: number; from: string; to: string } };
}

const flaky = ({ projectName, suite: _suite, ...test }: FlakyTest) => ({ ...test, project: projectName });
const slow = ({ projectName, suite: _suite, ...test }: SlowTest) => ({ ...test, project: projectName });

export const INSIGHT_TOOLS: AgentTool<any>[] = [
  {
    definition: {
      name: "compare_runs",
      description: "Compares a run with another one of the same project (baseExecutionId) or, without it, with the last earlier run that passed: which tests fail now and passed before, still fail, were fixed, are slower, are new or did not run. Check environment, branch, commit and selection of both sides before saying why.",
      inputSchema: objectSchema({ executionId: { type: "string" }, baseExecutionId: { type: "string", description: "The run to compare with. Default: the last earlier one that passed" } }, ["executionId"]),
    },
    input: z.object({ executionId: z.string().min(1), baseExecutionId: z.string().min(1).optional() }),
    run: async ({ executionId, baseExecutionId }: { executionId: string; baseExecutionId?: string }, workspace: WorkspaceId) => {
      const job = await requireExecution(workspace, executionId);
      const chosen = baseExecutionId ? await requireExecution(workspace, baseExecutionId) : undefined;
      if (chosen?.id === job.id) throw new ToolError("They are the same run.");
      if (chosen && chosen.projectId !== job.projectId) throw new ToolError("The two runs are of different projects.");
      withResults(job);
      const base = chosen ?? await lastPassed(workspace, job);
      if (!base) throw new ToolError("This project has no earlier run that passed. Say which one to compare with in baseExecutionId.");
      const { counts, tests } = compareRuns(withResults(base), job);
      return {
        project: job.projectName, projectId: job.projectId, base: { ...sideOf(base), chosen: chosen ? "asked" : "last that passed" }, run: sideOf(job), counts,
        tests: tests.slice(0, 2 * MOST).map(({ suite: _suite, message, ...test }) => ({ ...test, message: message ? prepareText(message, 600) : undefined })),
        moreTests: Math.max(0, tests.length - 2 * MOST),
      };
    },
  },
  {
    definition: {
      name: "find_flaky_tests",
      description: `Unstable tests of a period: they passed on a retry, passed and failed with the same commit, or changed result two or more times in the same environment and branch. A test that broke or was fixed once is not here. testsWithFewRuns have less than ${ENOUGH_RUNS} runs: nothing can be said of them.`,
      inputSchema: objectSchema(PERIOD),
    },
    input: periodInput,
    run: async (input: PeriodInput, workspace: WorkspaceId) => {
      const { tests, ...found } = await ofPeriod("flaky", input, workspace, 1, findFlakyTests);
      return { ...found, tests: tests.slice(0, MOST).map(flaky), moreTests: Math.max(0, tests.length - MOST) };
    },
  },
  {
    definition: {
      name: "find_slow_tests",
      description: `The slowest tests of a period in each environment, by the median of the times that they passed, and the ones that are much slower than in the previous period of the same length (only with ${ENOUGH_RUNS} or more runs in both).`,
      inputSchema: objectSchema(PERIOD),
    },
    input: periodInput,
    run: async (input: PeriodInput, workspace: WorkspaceId) => {
      const { slowest, slowerThanBefore, ...found } = await ofPeriod("slow", input, workspace, 2, findSlowTests);
      return { ...found, slowest: slowest.slice(0, 15).map(slow), slowerThanBefore: slowerThanBefore.slice(0, 15).map(slow) };
    },
  },
];
