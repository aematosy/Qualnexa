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

import type {
  ProjectInspectionService,
} from "../core/inspection/project-inspection-service.js";

import {
  getProject,
  listProjects,
  saveProject,
} from "../core/project/project-store.js";

import {
  diffCatalogs,
} from "../core/project/catalog-diff.js";

const inspectSchema =
  z.object({
    name:
      z.string()
        .min(1),

    sourceType:
      z.literal(
        "LOCAL_PATH",
      ),

    location:
      z.string()
        .min(1),

    provider:
      z.string()
        .optional(),

    branch:
      z.string()
        .optional(),

    commit:
      z.string()
        .optional(),
  });

export async function projectRoutes(
  app: FastifyInstance,
  inspectionService:
    ProjectInspectionService,
): Promise<void> {

  app.get(
    "/api/projects",
    async (request) => {
      return listProjects(workspaceOf(request));
    },
  );

  app.post(
    "/api/projects/inspect",
    async (
      request,
      reply,
    ) => {

      const parsed =
        inspectSchema.safeParse(
          request.body,
        );

      if (!parsed.success) {
        return reply
          .code(400)
          .send({
            message:
              "Invalid project inspection request.",
            issues:
              parsed.error.issues,
          });
      }

      try {
        const manifest =
          await inspectionService.inspect(
            parsed.data.name,
            {
              type:
                parsed.data.sourceType,

              location:
                parsed.data.location,

              provider:
                parsed.data.provider,

              branch:
                parsed.data.branch,

              commit:
                parsed.data.commit,
            },
          );

        // Re-registering a location keeps its id: return what was stored.
        return await saveProject(
          workspaceOf(request),
          manifest,
        );
      } catch (error) {
        if (error instanceof DatabaseUnavailableError) throw error;
        return reply
          .code(400)
          .send({
            message:
              error instanceof Error
                ? error.message
                : "Project inspection failed.",
          });
      }
    },
  );

  // Re-inspects a registered project from its stored source. The project
  // keeps its id and name (so executions and preferences stay attached);
  // only its manifest is replaced. A failed inspection changes nothing.
  app.post<{ Params: { id: string } }>(
    "/api/projects/:id/rescan",
    async (
      request,
      reply,
    ) => {

      const stored =
        await getProject(
          workspaceOf(request),
          request.params.id,
        );

      if (!stored) {
        return reply
          .code(404)
          .send({
            message:
              "Project not found.",
          });
      }

      if (stored.source.type === "LOCAL_UPLOAD") {
        return reply
          .code(400)
          .send({
            message:
              "This project was uploaded as a copy. Upload it again to refresh its tests.",
          });
      }

      if (stored.source.type === "CI") {
        return reply
          .code(400)
          .send({
            message:
              "This project has no code to scan: its results arrive from CI.",
          });
      }

      try {
        const manifest =
          await inspectionService.inspect(
            stored.name,
            stored.source,
          );

        const project =
          await saveProject(workspaceOf(request), {
            ...manifest,
            id: stored.id,
          });

        return {
          project,
          summary:
            diffCatalogs(
              stored.testCatalog,
              project.testCatalog,
            ),
        };
      } catch (error) {
        if (error instanceof DatabaseUnavailableError) throw error;
        return reply
          .code(400)
          .send({
            message:
              error instanceof Error
                ? error.message
                : "Project re-scan failed.",
          });
      }
    },
  );
}
