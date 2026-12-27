import { workspaceOfProject } from "../core/project/project-store.js";
import { note, noteLimit } from "./security-routes.js";
import { LimitReachedError } from "../core/workspaces/limits.js";
import {
  DatabaseUnavailableError,
} from "../infrastructure/persistence/database.js";

import {
  requireAdmin,
  workspaceOf,
} from "./auth-guard.js";

import {
  createWriteStream,
} from "node:fs";

import {
  readFile,
} from "node:fs/promises";

import {
  fileURLToPath,
} from "node:url";

import {
  pipeline,
} from "node:stream/promises";

import {
  join,
} from "node:path";

import type {
  FastifyInstance,
  FastifyReply,
} from "fastify";

import {
  z,
} from "zod";

import {
  isHosted,
} from "../config/hosted.js";

import {
  RateLimiter,
} from "./auth-routes.js";

import {
  createIngestToken,
  listIngestTokens,
  revokeIngestToken,
  verifyIngestToken,
} from "../core/ingestion/ingest-tokens.js";

import {
  IngestionError,
  type IngestionService,
} from "../core/ingestion/ingestion-service.js";

import {
  getProject,
  listProjects,
} from "../core/project/project-store.js";

import {
  registerCiProject,
} from "../core/project/ci-project.js";

import {
  listExecutionFacets,
  listExecutions,
} from "../core/execution/execution-store.js";

export const MAX_INGEST_BYTES = 50 * 1024 * 1024;
export const MAX_INGEST_FILES = 200;
/** Per project, when Qualnexa is published. */
export const MAX_INGEST_PER_MINUTE = 30;

const text = (max: number) => z.string().trim().min(1).max(max).optional();

const metadataSchema = z.object({
  branch: text(255),
  commit: text(80),
  commitMessage: text(2_000),
  environment: text(120),
  ciProvider: z.enum(["github", "gitlab", "jenkins", "azure", "other"]).default("other"),
  pipelineUrl: z.string().trim().url().refine((value) => /^https?:\/\//i.test(value), "pipelineUrl must be an http(s) URL").optional(),
  buildNumber: text(120),
  startedAt: z.string().trim().datetime({ offset: true }).optional(),
  finishedAt: z.string().trim().datetime({ offset: true }).optional(),
  framework: z.string().trim().regex(/^[A-Za-z0-9 ._-]{1,40}$/).optional(),
  externalId: text(200),
  analyze: z.enum(["true", "false", "1", "0"]).optional().transform((value) => value === "true" || value === "1"),
});

/** Keeps a safe file name; repeated names get a numeric prefix. */
export function safeName(name: string, index: number, used: Set<string>): string {
  const base = (name.split(/[\\/]/).pop() ?? "file").replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "") || "file";
  const unique = used.has(base) ? `${index}-${base}` : base;
  used.add(unique);
  return unique;
}

function unauthorized(reply: FastifyReply) {
  return reply
    .code(401)
    .header("WWW-Authenticate", "Bearer")
    .send({ message: "A valid ingest token is required: Authorization: Bearer qnx_…" });
}

/**
 * CI ingestion: POST /api/ingest/v1/executions (token-authenticated) and the
 * management of ingest tokens for the UI.
 */
export async function ingestRoutes(
  app: FastifyInstance,
  service: IngestionService,
): Promise<void> {

  const perProject = new RateLimiter(MAX_INGEST_PER_MINUTE, 60_000);

  app.post("/api/ingest/v1/executions", async (request, reply) => {
    const header = request.headers.authorization ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
    const tokenInfo = token ? await verifyIngestToken(token) : undefined;

    if (!tokenInfo) {
      return unauthorized(reply);
    }

    if (isHosted() && !perProject.allow(tokenInfo.projectId)) {
      return reply.code(429).header("Retry-After", "60").send({ code: "rate_limited", message: `At most ${MAX_INGEST_PER_MINUTE} publications per minute and project. Try again in a minute.` });
    }

    if (!request.isMultipart()) {
      return reply.code(415).send({ message: "Send multipart/form-data: metadata fields and file fields (JUnit XML, Allure *-result.json, Cucumber JSON, Playwright JSON, optional .zip)." });
    }

    const { executionId, directory } = await service.allocate();
    const fields: Record<string, string> = {};
    const used = new Set<string>();
    let files = 0;
    let bytes = 0;

    const fail = async (code: number, message: string) => {
      await service.discard(executionId);
      return reply.code(code).send({ message });
    };

    try {
      for await (const part of request.parts({ limits: { fileSize: MAX_INGEST_BYTES, files: MAX_INGEST_FILES + 1, fields: 50, fieldSize: 10_000 } })) {
        if (part.type === "field") {
          if (typeof part.value === "string") fields[part.fieldname] = part.value;
          continue;
        }

        files += 1;

        if (files > MAX_INGEST_FILES) {
          part.file.resume();
          return await fail(413, `At most ${MAX_INGEST_FILES} files per publication.`);
        }

        const name = safeName(part.filename || `file-${files}`, files, used);
        part.file.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
        });
        await pipeline(part.file, createWriteStream(join(directory, name)));

        if (part.file.truncated || bytes > MAX_INGEST_BYTES) {
          return await fail(413, `The publication exceeds ${MAX_INGEST_BYTES / 1024 / 1024} MB.`);
        }
      }
    } catch (error) {
      const tooLarge = error instanceof Error && /limit|too large/i.test(error.message);
      return await fail(tooLarge ? 413 : 400, tooLarge ? "The publication exceeds the size limits." : "The multipart body could not be read.");
    }

    const metadata = metadataSchema.safeParse(fields);

    if (!metadata.success) {
      const issue = metadata.error.issues[0];
      return fail(400, `Invalid ${issue?.path.join(".") || "metadata"}: ${issue?.message ?? "invalid value"}`);
    }

    const previous = await service.existing(tokenInfo.projectId, metadata.data.externalId);

    if (previous) {
      await service.discard(executionId);
      return reply.code(200).send(service.outcomeOf(previous, true));
    }

    try {
      const outcome = await service.complete(tokenInfo.projectId, executionId, metadata.data);
      request.log.info({ executionId, projectId: tokenInfo.projectId, status: outcome.status, files }, "CI results ingested");
      return reply.code(outcome.duplicate ? 200 : 201).send(outcome);
    } catch (error) {
      if (error instanceof IngestionError) {
        return await fail(400, error.message);
      }
      if (error instanceof LimitReachedError) {
        await noteLimit(request, await workspaceOfProject(tokenInfo.projectId), error);
        return await fail(error.statusCode, error.message);
      }
      await service.discard(executionId);
      throw error;
    }
  });

  // --- CI-only projects and token management (UI) -------------------------------------

  app.post("/api/projects/ci", async (request, reply) => {
    const parsed = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "name is required (max 120 characters)." });

    try {
      return reply.code(201).send(await registerCiProject(workspaceOf(request), parsed.data.name));
    } catch (error) {
      if (error instanceof DatabaseUnavailableError || error instanceof LimitReachedError) throw error;
      return reply.code(400).send({ message: error instanceof Error ? error.message : "Invalid project name." });
    }
  });

  app.get("/api/projects/:id/ingest-tokens", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!await getProject(workspaceOf(request), id)) return reply.code(404).send({ message: "Project not found." });
    return listIngestTokens(workspaceOf(request), id);
  });

  app.post("/api/projects/:id/ingest-tokens", { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(request.body);

    if (!await getProject(workspaceOf(request), id)) return reply.code(404).send({ message: "Project not found." });
    if (!parsed.success) return reply.code(400).send({ message: "name is required (max 80 characters)." });

    const { token, info } = await createIngestToken(id, parsed.data.name);
    await note(request, "KEY_CREATED", parsed.data.name);
    // The only response that ever contains the token value.
    return reply.code(201).header("Cache-Control", "no-store").send({ token, info });
  });

  app.delete("/api/ingest-tokens/:id", { preHandler: requireAdmin }, async (request, reply) => {
    const revoked = await revokeIngestToken(workspaceOf(request), (request.params as { id: string }).id);
    if (revoked) await note(request, "KEY_REVOKED", revoked.name);
    return revoked ? revoked : reply.code(404).send({ message: "Token not found." });
  });

  // How far each project is from receiving the results of its pipeline.
  app.get("/api/integrations", async (request) => {
    const workspace = workspaceOf(request);
    const tokens = (await listIngestTokens(workspace)).filter((token) => !token.revokedAt);
    const connected = (await listProjects(workspace)).filter((project) => project.source.type === "CI" || tokens.some((token) => token.projectId === project.id));
    return Promise.all(connected.map(async ({ id }) => ({
      projectId: id,
      activeKeys: tokens.filter((token) => token.projectId === id).length,
      // A new key has not proved anything yet, although there are results of an earlier one.
      keyUsed: tokens.some((token) => token.projectId === id && token.lastUsedAt),
      last: (await listExecutions(workspace, { trigger: "CI", projectId: id }, 1)).items[0],
    })));
  });

  // Recent publications and filter values for the UI.
  app.get("/api/ingest/recent", async (request) => {
    const { projectId } = request.query as { projectId?: string };
    return (await listExecutions(workspaceOf(request), { trigger: "CI", projectId: projectId || undefined }, 20)).items;
  });

  // The publish script, so pipelines can fetch it from this Qualnexa.
  app.get("/api/ingest/qualnexa-publish.sh", async (_request, reply) => {
    const script = fileURLToPath(new URL("../../../ci/qualnexa-publish.sh", import.meta.url));
    try {
      return reply.type("text/x-shellscript; charset=utf-8").send(await readFile(script, "utf8"));
    } catch {
      return reply.code(404).send({ message: "Publish script not found in this installation (ci/qualnexa-publish.sh)." });
    }
  });

  app.get("/api/executions/facets", async (request) => {
    const { projectId } = request.query as { projectId?: string };
    return listExecutionFacets(workspaceOf(request), projectId || undefined);
  });
}
