import {
  inTurn,
  requireRoomForRun,
} from "../core/workspaces/limits.js";

import {
  workspaceOf,
} from "./auth-guard.js";

import {
  DatabaseUnavailableError,
} from "../infrastructure/persistence/database.js";

import type {
  FastifyInstance,
} from "fastify";

import {
  z,
} from "zod";

import {
  isHosted,
} from "../config/hosted.js";

import {
  prepareExecutionPlan,
} from "../core/execution/prepare-plan.js";

import {
  RunnerService,
} from "../core/runners/runner-service.js";

import {
  GitHubError,
} from "../core/github/github-client.js";

import {
  GitHubNotConfiguredError,
  GitHubRunService,
} from "../core/github/github-run-service.js";

import type {
  RemoteExecutor,
} from "../core/execution/remote-executor.js";

import type {
  ProjectManifest,
} from "../core/project/model.js";
import {
  TOOL_VERSION,
} from "../core/project/tool-versions.js";

import {
  NOT_IN_HOSTED_MODE,
} from "./hosted-guard.js";

import type {
  ExecutionRequest,
} from "../core/execution/model.js";

import {
  ExecutionService,
} from "../core/execution/execution-service.js";

import {
  getProject,
} from "../core/project/project-store.js";

import {
  getExecutionJob,
  getExecutionPlan,
  saveExecutionPlan,
} from "../core/execution/execution-store.js";

import {
  getExecutionPreferences,
} from "../core/execution/execution-preferences-store.js";

import {
  openArtifact,
} from "../core/storage/execution-files.js";

import {
  readLogEntries,
} from "../core/execution/execution-log-store.js";

import {
  InvalidCursorError,
  isActiveStatus,
  listActiveExecutionJobs,
  listExecutions,
} from "../core/execution/execution-store.js";

import type {
  ExecutionLogPage,
} from "../core/execution/model.js";

export const selectionSchema =
  z.discriminatedUnion(
    "type",
    [
      z.object({
        type:
          z.literal("ALL"),
      }),

      z.object({
        type:
          z.literal(
            "CONTAINER",
          ),

        containerId:
          z.string()
            .min(1),
      }),

      z.object({
        type:
          z.literal(
            "TESTS",
          ),

        testIds:
          z.array(
            z.string(),
          )
            .min(1),

        exampleLines:
          z.record(
            z.string(),
            z.array(
              z.number().int().positive(),
            ).min(1),
          )
            .optional(),
      }),

      z.object({
        type:
          z.literal(
            "LABELS",
          ),

        labels:
          z.array(
            z.string(),
          )
            .min(1),

        labelMatch:
          z.enum([
            "ANY",
            "ALL",
          ])
            .default("ANY"),

        containerId:
          z.string()
            .min(1)
            .optional(),
      }),
    ],
  );

export const toolVersionsSchema =
  z.partialRecord(
    z.enum(["JAVA", "NODE", "PYTHON", "DOTNET", "OTHER"]),
    z.string()
      .regex(TOOL_VERSION),
  );

const requestSchema =
  z.object({
    projectId:
      z.string()
        .min(1),

    selection:
      selectionSchema,

    environment:
      z.string()
        .optional(),

    parameters:
      z.record(
        z.string(),
        z.union([
          z.string(),
          z.number(),
          z.boolean(),
        ]),
      )
        .optional(),

    toolVersions:
      toolVersionsSchema
        .optional(),
  });

const EXECUTION_STATUSES = [
  "QUEUED",
  "RUNNING",
  "PASSED",
  "FAILED",
  "NO_RESULTS",
  "ERROR",
  "CANCELLED",
  "TIMEOUT",
] as const;

const listLimitSchema =
  z.coerce
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50);

const recentQuerySchema =
  z.object({
    limit: listLimitSchema,
  });

const historyQuerySchema =
  z.object({
    projectId:
      z.string()
        .min(1)
        .optional(),

    // ?status=FAILED&status=ERROR arrives as an array, a single one as a string.
    status:
      z.union([
        z.enum(EXECUTION_STATUSES),
        z.array(
          z.enum(EXECUTION_STATUSES),
        ),
      ])
        .optional()
        .transform(
          (value) =>
            value === undefined
              ? undefined
              : Array.isArray(value)
                ? value
                : [value],
        ),

    limit:
      listLimitSchema,

    cursor:
      z.string()
        .min(1)
        .optional(),

    branch:
      z.string()
        .min(1)
        .max(200)
        .optional(),

    environment:
      z.string()
        .min(1)
        .max(200)
        .optional(),

    trigger:
      z.enum(["MANUAL", "SCHEDULED", "API", "CI", "RETRY"])
        .optional(),
  });

/** RFC 6266: a plain ASCII name plus the real one, whatever its characters. */
export function attachmentDisposition(
  name: string,
): string {
  const plain =
    name.replace(/[^\x20-\x7e]|["\\%]/g, "_");

  const encoded =
    encodeURIComponent(name)
      .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

const DEFAULT_LOG_PAGE_SIZE = 1000;

const MAX_LOG_PAGE_SIZE = 5000;

const logQuerySchema =
  z.object({
    after:
      z.coerce
        .number()
        .int()
        .min(0)
        .default(0),

    limit:
      z.coerce
        .number()
        .int()
        .min(1)
        .max(MAX_LOG_PAGE_SIZE)
        .default(DEFAULT_LOG_PAGE_SIZE),
  });

const startJobSchema =
  z.object({
    planId:
      z.string()
        .min(1),
  });

export async function executionRoutes(
  app: FastifyInstance,
  executionService:
    ExecutionService,
  runners:
    RunnerService = new RunnerService(),
  gitHub:
    GitHubRunService = new GitHubRunService(),
): Promise<void> {

  /** Who runs a project whose code is not on this machine. */
  const remoteOf = (project: ProjectManifest): RemoteExecutor | undefined =>
    project.source.type === "RUNNER" ? runners : project.github ? gitHub : undefined;

  app.post(
    "/api/executions/plan",
    async (
      request,
      reply,
    ) => {

      const parsed =
        requestSchema.safeParse(
          request.body,
        );

      if (!parsed.success) {
        return reply
          .code(400)
          .send({
            message:
              "Invalid execution request.",

            issues:
              parsed.error.issues,
          });
      }

      const project =
        await getProject(
          workspaceOf(request),
          parsed.data.projectId,
        );

      if (!project) {
        return reply
          .code(404)
          .send({
            message:
              "Project not found.",
          });
      }

      const remote = remoteOf(project);

      // Published, nothing runs on this machine.
      if (isHosted() && !remote) {
        return reply.code(403).send(NOT_IN_HOSTED_MODE);
      }

      if (remote && !await remote.mayRun(project, request.account?.role)) {
        return reply
          .code(403)
          .send({
            code: "forbidden",
            message: "Only administrators can run the tests of this project.",
          });
      }

      try {
        const executionRequest:
          ExecutionRequest = {
            projectId:
              parsed.data.projectId,

            selection:
              parsed.data.selection,

            environment:
              parsed.data.environment,

            parameters:
              parsed.data.parameters,

            toolVersions:
              parsed.data.toolVersions,
          };

        const plan =
          remote
            ? await remote.plan(project, executionRequest)
            : await prepareExecutionPlan(executionService, project, executionRequest);

        saveExecutionPlan(
          plan,
        );

        return plan;

      } catch (error) {
        if (error instanceof DatabaseUnavailableError) throw error;
        return reply
          .code(400)
          .send({
            message:
              error instanceof Error
                ? error.message
                : "Unable to create execution plan.",
          });
      }
    },
  );

  app.post(
    "/api/executions/jobs",
    async (
      request,
      reply,
    ) => {

      const parsed =
        startJobSchema.safeParse(
          request.body,
        );

      if (!parsed.success) {
        return reply
          .code(400)
          .send({
            message:
              "Invalid job request.",

            issues:
              parsed.error.issues,
          });
      }

      const plan =
        await getExecutionPlan(
          workspaceOf(request),
          parsed.data.planId,
        );

      if (!plan) {
        return reply
          .code(404)
          .send({
            message:
              "Execution plan not found. Prepare it again before running.",
          });
      }

      if (plan.status !== "READY") {
        return reply
          .code(400)
          .send({
            message:
              "Execution plan is not ready.",
          });
      }

      const project =
        await getProject(
          workspaceOf(request),
          plan.projectId,
        );

      if (!project) {
        return reply
          .code(404)
          .send({
            message:
              "Project not found.",
          });
      }

      const remote = remoteOf(project);

      // Published, nothing runs on this machine.
      if (isHosted() && !remote) {
        return reply.code(403).send(NOT_IN_HOSTED_MODE);
      }

      if (remote && !await remote.mayRun(project, request.account?.role)) {
        return reply
          .code(403)
          .send({
            code: "forbidden",
            message: "Only administrators can run the tests of this project.",
          });
      }

      if (remote) {
        const workspace = workspaceOf(request);

        const { job, created } =
          await inTurn(workspace, async () => {
            // The same plan again (a double click) gets the execution that it already has.
            if (!(await listActiveExecutionJobs(workspace)).some((active) => active.planId === plan.id)) {
              await requireRoomForRun(workspace, { atOnce: true });
            }
            return remote.start(project, plan);
          });

        return reply
          .code(created ? 202 : 200)
          .send(job);
      }

      const preferences =
        await getExecutionPreferences(
          project.id,
        );

      // The same plan again (a double click, a retried request) answers with
      // the execution it already has.
      const { job, created } =
        await executionService.start(
          project,
          plan,
          // Only the UI starts executions today; other triggers
          // (SCHEDULED, API, CI, RETRY) will set their own value.
          "MANUAL",
          preferences,
        );

      return reply
        .code(created ? 202 : 200)
        .send(job);
    },
  );

  app.get(
    "/api/executions/jobs",
    async (
      request,
      reply,
    ) => {
      const parsed =
        recentQuerySchema.safeParse(
          request.query,
        );

      if (!parsed.success) {
        return reply
          .code(400)
          .send({
            message:
              "Invalid query: 'limit' must be an integer between 1 and 200.",
          });
      }

      return (await listExecutions(
        workspaceOf(request),
        {},
        parsed.data.limit,
      )).items;
    },
  );

  app.get(
    "/api/executions/jobs/:id/plan",
    async (
      request,
      reply,
    ) => {

      const { id } =
        request.params as {
          id: string;
        };

      const job =
        await getExecutionJob(workspaceOf(request), id);

      if (!job) {
        return reply
          .code(404)
          .send({
            message:
              "Execution job not found.",
          });
      }

      const plan =
        await getExecutionPlan(
          workspaceOf(request),
          job.planId,
        );

      if (!plan) {
        return reply
          .code(404)
          .send({
            message:
              "Execution plan not found for this job.",
          });
      }

      return {
        jobId: job.id,
        plan,
      };
    },
  );

  app.get(
    "/api/executions/jobs/:id",
    async (
      request,
      reply,
    ) => {

      const { id } =
        request.params as {
          id: string;
        };

      const job =
        await getExecutionJob(workspaceOf(request), id);

      if (!job) {
        return reply
          .code(404)
          .send({
            message:
              "Execution job not found.",
          });
      }

      return job;
    },
  );

  app.get(
    "/api/executions",
    async (
      request,
      reply,
    ) => {

      const parsed =
        historyQuerySchema.safeParse(
          request.query,
        );

      if (!parsed.success) {
        return reply
          .code(400)
          .send({
            message:
              "Invalid history query: 'status' must be an execution status and 'limit' an integer between 1 and 200.",

            issues:
              parsed.error.issues,
          });
      }

      try {
        return await listExecutions(
          workspaceOf(request),
          {
            projectId:
              parsed.data.projectId,

            branch:
              parsed.data.branch,

            environment:
              parsed.data.environment,

            trigger:
              parsed.data.trigger,

            statuses:
              parsed.data.status,
          },
          parsed.data.limit,
          parsed.data.cursor,
        );
      } catch (error) {
        if (error instanceof InvalidCursorError) {
          return reply
            .code(400)
            .send({
              message:
                "Invalid cursor: use the nextCursor returned by a previous page.",
            });
        }

        throw error;
      }
    },
  );

  app.get(
    "/api/executions/jobs/:id/logs",
    async (
      request,
      reply,
    ) => {

      const { id } =
        request.params as {
          id: string;
        };

      const parsed =
        logQuerySchema.safeParse(
          request.query,
        );

      if (!parsed.success) {
        return reply
          .code(400)
          .send({
            message:
              "Invalid log query: 'after' must be an integer >= 0 and 'limit' an integer between 1 and 5000.",

            issues:
              parsed.error.issues,
          });
      }

      const job =
        await getExecutionJob(workspaceOf(request), id);

      if (!job) {
        return reply
          .code(404)
          .send({
            message:
              "Execution job not found.",
          });
      }

      // Read the status before the entries: if the execution was already
      // finished, every entry it will ever have is on this page or later.
      const finished =
        !isActiveStatus(
          job.status,
        );

      const {
        entries,
        hasMore,
        expired,
      } =
        await readLogEntries(
          id,
          parsed.data.after,
          parsed.data.limit,
        );

      const page: ExecutionLogPage = {
        executionId:
          id,

        entries,

        lastSeq:
          entries.at(-1)?.seq ??
          parsed.data.after,

        hasMore,

        finished,

        expired,
      };

      return page;
    },
  );

  app.post(
    "/api/executions/jobs/:id/cancel",
    async (
      request,
      reply,
    ) => {

      const { id } =
        request.params as {
          id: string;
        };

      const job =
        await getExecutionJob(workspaceOf(request), id);

      if (!job) {
        return reply
          .code(404)
          .send({
            message:
              "Execution job not found.",
          });
      }

      if (
        job.status !== "QUEUED" &&
        job.status !== "RUNNING"
      ) {
        return reply
          .code(400)
          .send({
            message:
              "Execution job is not running.",
          });
      }

      const remote: RemoteExecutor | undefined = job.runner ? runners : job.github ? gitHub : undefined;

      if (remote) {
        const project =
          await getProject(workspaceOf(request), job.projectId);

        if (project && !await remote.mayRun(project, request.account?.role)) {
          return reply
            .code(403)
            .send({
              code: "forbidden",
              message: "Only administrators can stop the tests of this project.",
            });
        }

        try {
          await remote.cancel(job);
        } catch (error) {
          if (!(error instanceof GitHubError || error instanceof GitHubNotConfiguredError)) throw error;
          return reply.code(409).send({ message: error.message });
        }

        return reply
          .code(202)
          .send({
            message:
              "Cancellation requested.",
          });
      }

      const cancelled =
        await executionService.requestCancellation(
          id,
        );

      if (!cancelled) {
        return reply
          .code(409)
          .send({
            message:
              "Execution process is not available yet. Try again in a moment.",
          });
      }

      return reply
        .code(202)
        .send({
          message:
            "Cancellation requested.",
        });
    },
  );

  app.get(
    "/api/executions/jobs/:id/artifacts/:index/download",
    async (
      request,
      reply,
    ) => {

      const { id, index } =
        request.params as {
          id: string;
          index: string;
        };

      const job =
        await getExecutionJob(workspaceOf(request), id);

      if (!job) {
        return reply
          .code(404)
          .send({
            message:
              "Execution job not found.",
          });
      }

      const artifact =
        job.artifacts[
          Number(index)
        ];

      if (!artifact) {
        return reply
          .code(404)
          .send({
            message:
              job.filesExpiredAt
                ? "The files of this run were deleted for their age."
                : "Artifact not found.",
          });
      }

      const file =
        await openArtifact(
          id,
          artifact.relativePath,
        );

      if (!file) {
        return reply
          .code(404)
          .send({
            message:
              "Artifact file is no longer available.",
          });
      }

      if (file.sizeBytes !== undefined) {
        reply.header("Content-Length", file.sizeBytes);
      }

      reply.header(
        "Content-Disposition",
        attachmentDisposition(artifact.name),
      );

      return reply.send(file.stream);
    },
  );
}
