import type { FastifyInstance, FastifyRequest } from "fastify";

import { isHosted } from "../config/hosted.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

/**
 * What answers when Qualnexa is published. A route that is not here is
 * closed: anything that runs a process, reads a folder or edits a file must
 * stay out of this list.
 */
export const HOSTED_ROUTES = new Set([
  "GET /api/platform/status",

  "GET /api/auth/providers",
  "GET /api/auth/me",
  "PATCH /api/auth/me",
  "POST /api/auth/me/password",
  "POST /api/auth/me/sessions/revoke-others",
  "POST /api/auth/register",
  "POST /api/auth/login",
  "POST /api/auth/logout",
  "POST /api/auth/verify-email",
  "POST /api/auth/resend-verification",
  "POST /api/auth/password-reset",
  "POST /api/auth/password-reset/confirm",
  "GET /api/auth/invitations/:token",
  "POST /api/auth/invitations/:token/accept",
  "GET /api/auth/oauth/:provider/start",
  "GET /api/auth/oauth/:provider/callback",
  "POST /api/auth/me/providers/:provider",
  "DELETE /api/auth/me/providers/:provider",

  "GET /api/team",
  "POST /api/team/invitations",
  "POST /api/team/invitations/:id/resend",
  "DELETE /api/team/invitations/:id",
  "PATCH /api/team/users/:id",

  "GET /api/projects",
  "POST /api/projects/ci",
  "GET /api/projects/:id/ingest-tokens",
  "POST /api/projects/:id/ingest-tokens",
  "DELETE /api/ingest-tokens/:id",
  "POST /api/ingest/v1/executions",
  "GET /api/integrations",
  "GET /api/ingest/recent",
  "GET /api/ingest/qualnexa-publish.sh",

  "GET /api/github/repositories",
  "GET /api/github/workflows",
  "PUT /api/projects/:id/github",
  "DELETE /api/projects/:id/github",
  "GET /api/projects/:id/github/inputs",

  "GET /api/runners",
  "POST /api/runners/codes",
  "POST /api/runners/pairings/find",
  "GET /api/runners/pairings/:id",
  "POST /api/runners/pairings/:id/allow",
  "POST /api/runners/pairings/:id/deny",
  "PATCH /api/runners/:id",
  "DELETE /api/runners/:id",
  "POST /api/runners/:id/projects",
  "POST /api/runners/:id/folder",
  "GET /api/runners/:id/tools",
  // Only of the projects of a computer, that reads it.
  "GET /api/projects/:id/tests/source",
  "DELETE /api/runners/:id/projects/:projectId",
  "POST /api/runner/v1/connect",
  "POST /api/runner/v1/answers",
  "POST /api/runner/v1/pairings",
  "POST /api/runner/v1/pairings/:id/status",
  "POST /api/runner/v1/pairings/:id/cancel",
  "POST /api/runner/v1/heartbeat",
  "POST /api/runner/v1/goodbye",
  "POST /api/runner/v1/projects",
  "POST /api/runner/v1/next",
  "POST /api/runner/v1/folder",
  "POST /api/runner/v1/executions/:id/events",
  "POST /api/runner/v1/executions/:id/result",

  "GET /api/executions",
  "GET /api/executions/facets",
  "GET /api/executions/jobs",
  "GET /api/executions/jobs/:id",
  "GET /api/executions/jobs/:id/logs",
  "GET /api/executions/jobs/:id/plan",
  // These three only act on the projects of a connected computer or of GitHub.
  "POST /api/executions/plan",
  "POST /api/executions/jobs",
  "POST /api/executions/jobs/:id/cancel",
  "GET /api/executions/jobs/:id/artifacts/:index/download",
  "GET /api/executions/jobs/:id/artifacts/:index/view",
  "GET /api/reports/:id/:pass/*",

  "GET /api/analytics/dashboard",
  "GET /api/analytics/reports",
  "GET /api/analytics/comparison",
  "GET /api/analytics/test-history",

  "GET /api/ai/status",
  "GET /api/ai/analyses/latest",
  "GET /api/ai/analyses/:id",
  "POST /api/ai/analyses",
  "GET /api/ai/conversations",
  "POST /api/ai/conversations",
  "GET /api/ai/conversations/:id",
  "POST /api/ai/conversations/:id/messages",
  "POST /api/ai/conversations/:id/stop",
  "GET /api/ai/conversations/:id/live",
  "DELETE /api/ai/conversations/:id",
  "GET /api/ai/choices",
  "GET /api/ai/analyst",
  "POST /api/mcp",
  "GET /api/mcp",
  "DELETE /api/mcp",
  "POST /api/oauth/register",
  "GET /api/oauth/authorize",
  "POST /api/oauth/token",
  "POST /api/oauth/request",
  "POST /api/oauth/decision",
  "GET /api/oauth/connections",
  "PATCH /api/oauth/connections/:id",
  "DELETE /api/oauth/connections/:id",

  "GET /api/notifications/channels",
  "POST /api/notifications/channels",
  "PATCH /api/notifications/channels/:id",
  "DELETE /api/notifications/channels/:id",
  "POST /api/notifications/channels/:id/test",
  "GET /api/notifications/rules",
  "POST /api/notifications/rules",
  "PATCH /api/notifications/rules/:id",
  "DELETE /api/notifications/rules/:id",
  "GET /api/notifications/deliveries",

  "GET /api/usage",
  "GET /api/security/events",

  "GET /api/settings/summary",
  "GET /api/settings/config",
  "PUT /api/settings/config",
  "GET /api/settings/ai/providers",
  "GET /api/settings/ai/models",
  "PUT /api/settings/ai/models",
  "POST /api/settings/test/ai",
  "POST /api/settings/test/email",
]);

export const NOT_IN_HOSTED_MODE = {
  code: "not_in_hosted_mode",
  message: "This Qualnexa receives results from CI: it does not run projects or read their files. Connect GitHub or a computer from Settings.",
};

const needsThisComputer = (request: FastifyRequest): boolean => {
  const route = request.routeOptions.url;
  const method = request.method === "HEAD" ? "GET" : request.method;
  return route?.startsWith("/api/") === true && !HOSTED_ROUTES.has(`${method} ${route}`);
};

/** Without publishing it, the computer and its folders are of whoever installed Qualnexa: other spaces do not use them. */
export function installComputerGuard(app: FastifyInstance): void {
  app.addHook("onRequest", async (request, reply) => {
    if (request.account && request.account.workspace !== INITIAL_WORKSPACE && needsThisComputer(request)) {
      return reply.code(403).send({ code: "not_your_computer", message: "Only the space of whoever installed this Qualnexa uses its computer. Send your results from CI instead." });
    }
  });
}

/** Install it after the auth guard: without a session the answer is still 401. */
export function installHostedGuard(app: FastifyInstance): void {
  app.addHook("onRequest", async (request, reply) => {
    if (needsThisComputer(request)) return reply.code(403).send(NOT_IN_HOSTED_MODE);
  });
}

/**
 * Address of the visitor. Behind a hosting every connection comes from its
 * proxy, and only the header that proxy writes itself can be believed: its
 * name is configured, never guessed.
 */
export function clientIp(request: FastifyRequest, env: NodeJS.ProcessEnv = process.env): string {
  const header = isHosted(env) ? env.QUALNEXA_CLIENT_IP_HEADER?.trim().toLowerCase() : undefined;
  const value = header ? request.headers[header] : undefined;
  return typeof value === "string" && /^[0-9a-f.:]{3,45}$/i.test(value.trim()) ? value.trim() : request.ip;
}
