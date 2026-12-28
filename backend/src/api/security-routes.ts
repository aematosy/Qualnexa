import type { FastifyInstance, FastifyRequest } from "fastify";

import { appFacets, listSecurityEvents, OUTCOMES, recordSecurityEvent, type SecurityEventKind } from "../core/accounts/security-events.js";
import { listProjects } from "../core/project/project-store.js";
import { LimitReachedError } from "../core/workspaces/limits.js";
import type { WorkspaceId } from "../core/workspaces/workspace.js";
import { requireAdmin, workspaceOf } from "./auth-guard.js";

/** Notes what someone did. What they asked for goes on even if it cannot be noted. */
export async function note(request: FastifyRequest, kind: SecurityEventKind, detail?: string, who: { id?: string | undefined; workspace: WorkspaceId } | null = request.account ?? null): Promise<void> {
  try {
    await recordSecurityEvent({ kind, detail, userId: who?.id, workspace: who?.workspace });
  } catch (error) {
    request.log.error({ err: error, kind }, "security event not recorded");
  }
}

const REPEAT_MS = 60 * 60_000;
const refused = new Map<string, number>();

/** Once an hour for each limit of a space: a pipeline can insist many times. */
export async function noteLimit(request: FastifyRequest, workspace: WorkspaceId, error: LimitReachedError, now = Date.now()): Promise<void> {
  const key = `${workspace}:${error.message}`;
  if ((refused.get(key) ?? 0) > now) return;
  for (const [item, until] of refused) if (until <= now) refused.delete(item);
  refused.set(key, now + REPEAT_MS);
  await note(request, "LIMIT_REACHED", error.message, { id: request.account?.id, workspace });
}

/** Who entered, what changed and what was refused, for whoever administers a space. */
export async function securityRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onError", async (request, _reply, error) => {
    const cause: unknown = error;
    if (cause instanceof LimitReachedError && request.account) await noteLimit(request, request.account.workspace, cause);
  });

  app.get("/api/security/events", { preHandler: requireAdmin }, async (request) => {
    const query = request.query as Record<string, unknown>;
    const text = (name: string) => (typeof query[name] === "string" && query[name] ? query[name].slice(0, 100) : undefined);
    const source = text("source");
    const workspace = workspaceOf(request);
    const page = await listSecurityEvents({ workspace, owner: request.account?.owner === true }, text("before"), {
      source: source === "apps" || source === "accounts" ? source : undefined,
      client: text("client"), operation: text("operation"), outcome: OUTCOMES.find((outcome) => outcome === text("outcome")),
    });
    if (source !== "apps") return page;

    // The names are of now and only of this space: what an app asked about another one stays as it wrote it.
    const names = new Map((await listProjects(workspace)).map((project) => [`project:${project.id}`, project.name]));
    return {
      ...page, ...(text("before") ? {} : { facets: await appFacets(workspace) }),
      events: page.events.map((event) => ({ ...event, targetName: names.get(event.app?.target ?? "") })),
    };
  });
}
