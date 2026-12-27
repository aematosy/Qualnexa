import {
  workspaceOf,
} from "./auth-guard.js";

import {
  sharedAnalytics,
} from "../core/analytics/analytics-cache.js";

import type {
  FastifyInstance,
} from "fastify";

import {
  z,
} from "zod";

import {
  buildDashboard,
  DASHBOARD_PERIODS,
  periodBounds,
} from "../core/analytics/dashboard-analytics.js";

import {
  listActiveExecutionJobs,
  listExecutionsCreatedSince,
  listLatestExecutionPerProject,
} from "../core/execution/execution-store.js";

import {
  listProjects,
} from "../core/project/project-store.js";

import {
  buildReports,
} from "../core/analytics/reports-analytics.js";

import {
  buildComparison,
  COMPARISON_PERIODS,
  ComparisonError,
} from "../core/analytics/comparison-analytics.js";

import {
  buildTestHistory,
} from "../core/analytics/test-history.js";

import {
  listProjectExecutionsSince,
} from "../core/execution/execution-store.js";

const DAY_MS = 86_400_000;

const comparisonQuerySchema =
  z.object({
    dimension: z.enum(["environment", "branch"]).default("environment"),
    days: z.coerce.number().int().refine((value) => (COMPARISON_PERIODS as readonly number[]).includes(value), { message: `days must be one of ${COMPARISON_PERIODS.join(", ")}` }).default(14),
    tzOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
    projectId: z.string().min(1).optional(),
    a: z.string().min(1).max(300).optional(),
    b: z.string().min(1).max(300).optional(),
    includeUnchanged: z.enum(["true", "false"]).optional().transform((value) => value === "true"),
  }).refine((query) => (query.a === undefined) === (query.b === undefined), { message: "Send both a and b to compare." });

const testHistoryQuerySchema =
  z.object({
    projectId: z.string().min(1),
    testKey: z.string().min(3).max(2000).refine((value) => value.startsWith("c:") || value.startsWith("n:"), { message: "testKey must come from Qualnexa (c:… or n:…)." }),
    days: z.coerce.number().int().min(1).max(90).default(30),
  });

const STATUSES = ["QUEUED", "RUNNING", "PASSED", "FAILED", "NO_RESULTS", "ERROR", "CANCELLED", "TIMEOUT"] as const;

const dashboardQuerySchema =
  z.object({
    days:
      z.coerce.number()
        .int()
        .refine(
          (value): value is (typeof DASHBOARD_PERIODS)[number] =>
            (DASHBOARD_PERIODS as readonly number[]).includes(value),
          { message: `days must be one of ${DASHBOARD_PERIODS.join(", ")}` },
        )
        .default(14),

    // Date.getTimezoneOffset(): UTC-14:00 .. UTC+14:00.
    tzOffsetMinutes:
      z.coerce.number()
        .int()
        .min(-840)
        .max(840)
        .default(0),

    // The period as it was at that moment: a saved analysis with its own numbers.
    until:
      z.iso.datetime()
        .optional(),
  });

/** The moment asked for, never in the future. */
function momentOf(until: string | undefined): number {
  return until === undefined ? Date.now() : Math.min(Date.parse(until), Date.now());
}

const reportsQuerySchema =
  dashboardQuerySchema.extend({
    projectId:
      z.string()
        .min(1)
        .optional(),

    // Repeated (?status=FAILED&status=ERROR) or comma separated.
    status:
      z.union([z.string(), z.array(z.string())])
        .optional()
        .transform((value) => (value === undefined ? [] : (Array.isArray(value) ? value : [value]).flatMap((item) => item.split(","))).filter(Boolean))
        .pipe(z.array(z.enum(STATUSES))),
  });

const JSON_TYPE = "application/json; charset=utf-8";

export async function analyticsRoutes(
  app: FastifyInstance,
): Promise<void> {

  app.get("/api/analytics/comparison", async (request, reply) => {
    const parsed = comparisonQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Invalid comparison query." });

    const query = parsed.data;
    const now = Date.now();
    // One extra day covers any client time zone; the builder trims to the local period.
    const since = new Date(now - (query.days + 1) * DAY_MS).toISOString();

    try {
      return buildComparison(
        await listProjectExecutionsSince(workspaceOf(request), query.projectId, since),
        { dimension: query.dimension, days: query.days, tzOffsetMinutes: query.tzOffsetMinutes, now },
        query.a !== undefined && query.b !== undefined ? { a: query.a, b: query.b, includeUnchanged: query.includeUnchanged } : undefined,
      );
    } catch (error) {
      if (error instanceof ComparisonError) return reply.code(400).send({ message: error.message });
      throw error;
    }
  });

  app.get("/api/analytics/test-history", async (request, reply) => {
    const parsed = testHistoryQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Invalid test history query." });

    const { projectId, testKey, days } = parsed.data;
    const project = (await listProjects(workspaceOf(request))).find((item) => item.id === projectId);
    const since = new Date(Date.now() - days * DAY_MS).toISOString();
    return { projectId, projectName: project?.name, days, testKey, ...buildTestHistory(await listProjectExecutionsSince(workspaceOf(request), projectId, since), testKey) };
  });

  app.get(
    "/api/analytics/reports",
    async (request, reply) => {
      const parsed =
        reportsQuerySchema.safeParse(
          request.query,
        );

      if (!parsed.success) {
        return reply.code(400).send({
          message:
            parsed.error.issues[0]?.message ??
            "Invalid reports query.",
        });
      }

      const options = {
        days: parsed.data.days as (typeof DASHBOARD_PERIODS)[number],
        tzOffsetMinutes: parsed.data.tzOffsetMinutes,
        now: momentOf(parsed.data.until),
      };

      const json = await sharedAnalytics(workspaceOf(request), `reports ${JSON.stringify(parsed.data)}`, async () => buildReports(
        (await listExecutionsCreatedSince(
              workspaceOf(request),
          new Date(periodBounds(options).start).toISOString(),
        )).filter((item) => Date.parse(item.createdAt) <= options.now),
        (await listProjects(workspaceOf(request))).map((project) => ({ id: project.id, name: project.name })),
        { projectId: parsed.data.projectId, statuses: parsed.data.status },
        options,
      ));
      return reply.type(JSON_TYPE).send(json);
    },
  );

  app.get(
    "/api/analytics/dashboard",
    async (request, reply) => {
      const parsed =
        dashboardQuerySchema.safeParse(
          request.query,
        );

      if (!parsed.success) {
        return reply.code(400).send({
          message:
            parsed.error.issues[0]?.message ??
            "Invalid dashboard query.",
        });
      }

      const options = {
        days: parsed.data.days as (typeof DASHBOARD_PERIODS)[number],
        tzOffsetMinutes: parsed.data.tzOffsetMinutes,
        now: momentOf(parsed.data.until),
      };

      const bounds =
        periodBounds(options);

      const json = await sharedAnalytics(workspaceOf(request), `dashboard ${JSON.stringify(parsed.data)}`, async () => buildDashboard(
        {
          executions:
            (await listExecutionsCreatedSince(
              workspaceOf(request),
              new Date(bounds.previousStart).toISOString(),
            )).filter((item) => Date.parse(item.createdAt) <= options.now),
          latestPerProject:
            await listLatestExecutionPerProject(workspaceOf(request)),
          active:
            await listActiveExecutionJobs(workspaceOf(request)),
          projects:
            await listProjects(workspaceOf(request)),
        },
        options,
      ));
      return reply.type(JSON_TYPE).send(json);
    },
  );
}
