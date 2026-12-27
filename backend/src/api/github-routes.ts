import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import { GitHubError, REPOSITORY, WORKFLOW_FILE } from "../core/github/github-client.js";
import { gitHubClient, GitHubNotConfiguredError, type GitHubRunService } from "../core/github/github-run-service.js";
import { getProject, saveProject } from "../core/project/project-store.js";
import { requireAdmin, workspaceOf } from "./auth-guard.js";

const branch = z.string().trim().min(1).max(255).regex(/^[^\s~^:?*[\\\p{Cc}]+$/u);
const linkSchema = z.object({
  repository: z.string().trim().regex(REPOSITORY),
  workflow: z.string().trim().regex(WORKFLOW_FILE),
  branch,
  membersCanRun: z.boolean().default(false),
});

/** Sends what GitHub refused as an answer; rethrows anything else. */
function refused(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof GitHubNotConfiguredError) return reply.code(409).send({ code: "github_not_configured", message: error.message });
  // Never its own status: a 401 of GitHub is not a session that ended.
  if (error instanceof GitHubError) return reply.code(error.temporary ? 503 : 400).send({ code: "github_error", message: error.message });
  throw error;
}

/** Connects projects to a workflow of GitHub Actions, which then runs from Qualnexa. */
export async function gitHubRoutes(app: FastifyInstance, runs: GitHubRunService): Promise<void> {
  app.get("/api/github/repositories", { preHandler: requireAdmin }, async (request, reply) => {
    try {
      return await (await gitHubClient(workspaceOf(request))).repositories();
    } catch (error) {
      return refused(reply, error);
    }
  });

  app.get("/api/github/workflows", { preHandler: requireAdmin }, async (request, reply) => {
    const query = z.object({ repository: z.string().regex(REPOSITORY), branch }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ message: "Choose a repository and a branch." });
    const { repository } = query.data;
    try {
      const client = await gitHubClient(workspaceOf(request));
      const files = await client.workflows(repository);
      return await Promise.all(files.slice(0, 30).map(async (item) => {
        try {
          const { runnable, publishes } = await runs.describe(workspaceOf(request), { repository, workflow: item.file, branch: query.data.branch });
          return { ...item, runnable, publishes };
        } catch (error) {
          // Deleted in this branch, although GitHub still lists it.
          if (error instanceof GitHubError && error.status === 404) return { ...item, runnable: false, publishes: false };
          throw error;
        }
      }));
    } catch (error) {
      return refused(reply, error);
    }
  });

  app.put<{ Params: { id: string } }>("/api/projects/:id/github", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = linkSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "Choose a repository, a workflow and a branch." });
    const project = await getProject(workspaceOf(request), request.params.id);
    if (!project) return reply.code(404).send({ message: "Project not found." });
    if (project.source.type !== "CI") return reply.code(400).send({ message: "This project already runs somewhere else." });
    try {
      if (!(await runs.describe(workspaceOf(request), parsed.data)).runnable) {
        return reply.code(400).send({ message: `${parsed.data.workflow} cannot be started by hand: add workflow_dispatch to its triggers.` });
      }
      return await saveProject(workspaceOf(request), { ...project, github: parsed.data });
    } catch (error) {
      return refused(reply, error);
    }
  });

  app.delete<{ Params: { id: string } }>("/api/projects/:id/github", { preHandler: requireAdmin }, async (request, reply) => {
    const project = await getProject(workspaceOf(request), request.params.id);
    if (!project) return reply.code(404).send({ message: "Project not found." });
    return saveProject(workspaceOf(request), { ...project, github: undefined });
  });

  // What the workflow asks for, read when someone is going to run it.
  app.get<{ Params: { id: string } }>("/api/projects/:id/github/inputs", async (request, reply) => {
    const project = await getProject(workspaceOf(request), request.params.id);
    if (!project?.github) return reply.code(404).send({ message: "This project is not connected to a workflow of GitHub." });
    try {
      return (await runs.describe(workspaceOf(request), project.github)).inputs;
    } catch (error) {
      return refused(reply, error);
    }
  });

  runs.follow();
  app.addHook("preClose", async () => runs.stop());
}
