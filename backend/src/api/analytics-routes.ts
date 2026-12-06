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

export async function analyticsRoutes(
  app: FastifyInstance,
): Promise<void> {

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
