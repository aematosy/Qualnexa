import {
  note,
} from "./security-routes.js";

import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";

import type {
  AccountConfig,
} from "../core/accounts/account-config.js";

import {
  AccountError,
  createSession,
  resolveSession,
  type Account,
} from "../core/accounts/account-store.js";

import type {
  WorkspaceId,
} from "../core/workspaces/workspace.js";

import type {
  AccountService,
} from "../core/accounts/account-service.js";

import {
  SettingForbiddenError,
} from "../core/settings/settings-store.js";

import {
  SettingValidationError,
} from "../core/settings/settings-catalog.js";

declare module "fastify" {
  interface FastifyRequest {
    account?: Account | undefined;
    sessionToken?: string | undefined;
  }
}

export const SESSION_COOKIE = "qnx_session";

/**
 * Request URL as written to logs: invitation tokens, report passes and the
 * query of OAuth callbacks (code, state) are one-time secrets.
 */
export function redactUrl(url: string): string {
  return url
    .replace(/^(\/api\/auth\/invitations\/)[^/?]+/, "$1[redacted]")
    .replace(/^(\/api\/runners?\/(?:v1\/)?pairings\/)[^/?]+/, "$1[redacted]")
    .replace(/^(\/api\/oauth\/authorize)\?.*$/, "$1?[redacted]")
    .replace(/^(\/api\/reports\/[^/?]+\/)[^/?]+/, "$1[redacted]")
    .replace(/^(\/api\/auth\/oauth\/[^/?]+\/(?:start|callback))\?.*$/, "$1?[redacted]");
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Where AI apps connect and ask. The pages where a person allows them do need the session. */
const APP_PATHS = new Set(["/api/mcp", "/api/oauth/register", "/api/oauth/authorize", "/api/oauth/token"]);

/** Routes that answer without a session (each one checks what it needs itself). `path` is the route, e.g. `/api/auth/invitations/:token`. */
function isPublic(method: string, path: string, config: AccountConfig): boolean {
  if (path.startsWith("/api/auth/")) return !(path === "/api/auth/dev-mailbox" && config.production);
  if (method === "POST" && path === "/api/ingest/v1/executions") return true; // ingest token
  if ((method === "GET" || method === "HEAD") && path === "/api/reports/:id/:pass/*") return true; // signed pass
  if (method === "GET" && (path === "/api/ingest/qualnexa-publish.sh" || path === "/api/platform/status")) return true;
  return false;
}

function variants(url: string): string[] {
  try {
    const parsed = new URL(url);
    const out = [parsed.origin];
    if (parsed.hostname === "127.0.0.1") out.push(parsed.origin.replace("127.0.0.1", "localhost"));
    if (parsed.hostname === "localhost") out.push(parsed.origin.replace("localhost", "127.0.0.1"));
    return out;
  } catch {
    return [];
  }
}

/** Browser origins allowed to call the API with credentials. */
export function allowedOrigins(config: AccountConfig): string[] {
  return [...new Set([...variants(config.frontendUrl), ...variants(config.publicUrl)])];
}

function sameHostOrigin(request: FastifyRequest): string {
  return `${request.protocol}://${request.headers.host ?? ""}`;
}

/**
 * Every /api request resolves its session; non-public routes without one
 * get 401. State-changing requests coming from a foreign browser origin are
 * refused (CSRF), whatever the route.
 */
export function installAuthGuard(app: FastifyInstance, accounts: AccountService): void {
  app.decorateRequest("account", undefined);
  app.decorateRequest("sessionToken", undefined);

  app.addHook("onRequest", async (request, reply) => {
    // The route that is going to answer, not the address as it was written:
    // `/%61pi/projects` also reaches `/api/projects`.
    const path = request.routeOptions.url ?? request.url.split("?")[0] ?? "";
    if (!path.startsWith("/api/")) return;

    // The hosting asks this every few seconds: it must not keep the database awake.
    if (path === "/api/platform/status") return;

    // AI apps bring their own token, never the session of a browser.
    if (APP_PATHS.has(path)) return;

    // Connected computers bring their own token and also ask all the time.
    if (path.startsWith("/api/runner/v1/")) return;

    const config = await accounts.config();
    const origin = request.headers.origin;

    if (MUTATING.has(request.method) && origin && origin !== sameHostOrigin(request) && !allowedOrigins(config).includes(origin)) {
      return reply.code(403).send({ code: "forbidden_origin", message: "Request refused: unknown origin." });
    }

    const token = request.cookies[SESSION_COOKIE];
    const account = await resolveSession(token, config.sessionDays);

    if (account) {
      request.account = account;
      request.sessionToken = token;
    }

    if (!account && !isPublic(request.method, path, config)) {
      return reply.code(401).send({ code: "unauthenticated", message: "Sign in to continue." });
    }
  });
}

/** The space of whoever asks: everything a route reads or changes is of it. Without a session there is none. */
export function workspaceOf(request: FastifyRequest): WorkspaceId {
  if (!request.account) throw new AccountError(401, "unauthenticated", "Sign in to continue.");
  return request.account.workspace;
}

/** What is of the whole installation: only whoever looks after it. */
export async function requireOwner(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!request.account?.owner) {
    await reply.code(403).send({ code: "forbidden", message: "Only the owner of this Qualnexa can do this." });
  }
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!request.account) {
    await reply.code(401).send({ code: "unauthenticated", message: "Sign in to continue." });
    return;
  }

  if (request.account.role !== "ADMIN") {
    await reply.code(403).send({ code: "forbidden", message: "Only administrators can do this." });
  }
}

export async function startSession(reply: FastifyReply, request: FastifyRequest, account: Account, config: AccountConfig, method: string): Promise<void> {
  await note(request, "SIGN_IN", method, account);
  const token = await createSession(account.id, config.sessionDays, request.headers["user-agent"]);
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: config.production,
    maxAge: config.sessionDays * 86_400,
  });
}

export function clearSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

/** Sends AccountError / SettingValidationError as JSON; rethrows anything else. */
export function sendKnownError(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof AccountError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
  if (error instanceof SettingForbiddenError) return reply.code(403).send({ code: "forbidden", message: error.message });
  if (error instanceof SettingValidationError) return reply.code(400).send({ code: "invalid_setting", message: error.message });
  throw error;
}

/** What the frontend may know about an account. */
export function publicAccount(account: Account) {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    owner: account.owner,
    status: account.status,
    verified: account.verified,
    hasPassword: account.hasPassword,
    providers: account.providers,
    createdAt: account.createdAt,
    lastLoginAt: account.lastLoginAt,
  };
}
