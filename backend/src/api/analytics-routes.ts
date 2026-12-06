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

const STATUSES = ["QUEUED", "RUNNING", "PASSED", "FAILED", "ERROR", "CANCELLED", "TIMEOUT"] as const;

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
  });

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

export async function analyticsRoutes(
  app: FastifyInstance,
): Promise<void> {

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
        now: Date.now(),
      };

      return buildReports(
        listExecutionsCreatedSince(
          new Date(periodBounds(options).start).toISOString(),
        ),
        listProjects().map((project) => ({ id: project.id, name: project.name })),
        { projectId: parsed.data.projectId, statuses: parsed.data.status },
        options,
      );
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
        now: Date.now(),
      };

      const bounds =
        periodBounds(options);

      return buildDashboard(
        {
          executions:
            listExecutionsCreatedSince(
              new Date(bounds.previousStart).toISOString(),
            ),
          latestPerProject:
            listLatestExecutionPerProject(),
          active:
            listActiveExecutionJobs(),
          projects:
            listProjects(),
        },
        options,
      );
    },
  );
}
