import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { isLegacyRequest } from "@modelcontextprotocol/server";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import type { AccountConfig } from "../core/accounts/account-config.js";
import { recordSecurityEvent, type SecurityEventKind } from "../core/accounts/security-events.js";
import {
  allow, changeSourceAccess, createRequest, exchangeCode, listConnections, readRequest, renew, resolveAccess, revokeConnection, scopesNow, type ConsentAction,
} from "../core/connections/app-connections.js";
import { checkRedirect, clientReader, registerClient, type Client, type ReadClient } from "../core/connections/client-identity.js";
import { askedScopes, BASIC_SCOPES, SCOPES, SOURCE_SCOPE, writeScopes } from "../core/connections/scopes.js";
import { OAuthError } from "../core/connections/sealed.js";
import { createGate, scopeMessage, type Visit } from "../mcp/gate.js";
import { answerLegacy } from "../mcp/legacy.js";
import { modernMcp } from "../mcp/modern.js";
import { InMemoryRateLimitStore, MINUTE, type RateLimitStore } from "../mcp/rate-limits.js";
import { allowedOrigins } from "./auth-guard.js";

/** Where AI apps ask for permission and where they ask about the tests (MCP, Streamable HTTP, without sessions). */

const { version: VERSION } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
const REGISTRATIONS_PER_MINUTE = 30;
/** Each one can read an address of outside. */
const REQUESTS_PER_MINUTE = 60;

const registerSchema = z.object({ client_name: z.string().max(500).optional(), redirect_uris: z.array(z.string().max(500)).max(10) });

export function mcpRoutes(app: FastifyInstance, readConfig: () => Promise<AccountConfig>, { limits = new InMemoryRateLimitStore(), readClient = clientReader() }: { limits?: RateLimitStore; readClient?: ReadClient } = {}): void {
  const gate = createGate(limits);
  const modern = modernMcp(gate, VERSION);
  const base = async () => {
    const config = await readConfig();
    return { issuer: new URL(config.publicUrl).origin, web: config.frontendUrl };
  };

  const resource = async () => {
    const { issuer } = await base();
    return { resource: `${issuer}/api/mcp`, authorization_servers: [issuer], scopes_supported: BASIC_SCOPES, bearer_methods_supported: ["header"], resource_name: "Qualnexa" };
  };
  app.get("/.well-known/oauth-protected-resource", resource);
  app.get("/.well-known/oauth-protected-resource/api/mcp", resource);
  app.get("/.well-known/oauth-authorization-server", async () => {
    const { issuer } = await base();
    return {
      issuer,
      authorization_endpoint: `${issuer}/api/oauth/authorize`,
      token_endpoint: `${issuer}/api/oauth/token`,
      // How an app says who it is: with its own address (CIMD), and by registering (DCR) only if it does not have one.
      client_id_metadata_document_supported: true,
      registration_endpoint: `${issuer}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      // Asked for apart: an app that asks for everything that exists is still not given the code without the person.
      scopes_supported: SCOPES,
      authorization_response_iss_parameter_supported: true,
    };
  });

  const refuse = (reply: FastifyReply, error: unknown) => {
    if (!(error instanceof OAuthError)) throw error;
    return reply.code(error.error === "invalid_client" ? 401 : 400).send({ error: error.error, error_description: error.message });
  };

  app.post("/api/oauth/register", { bodyLimit: 16_384 }, async (request, reply) => {
    if (await limits.hit("oauth:register", MINUTE) > REGISTRATIONS_PER_MINUTE) return reply.code(429).send({ error: "temporarily_unavailable", error_description: "Try again in a minute." });
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_client_metadata", error_description: "redirect_uris is required." });
    const { client_name, redirect_uris } = parsed.data;
    try {
      return reply.code(201).send({
        client_id: registerClient(client_name, redirect_uris), client_id_issued_at: Math.floor(Date.now() / 1000), client_name, redirect_uris,
        token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: writeScopes(BASIC_SCOPES),
      });
    } catch (error) {
      return refuse(reply, error);
    }
  });

  app.get("/api/oauth/authorize", async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const text = (name: string) => (typeof query[name] === "string" ? query[name] : "");
    const { issuer, web } = await base();
    const redirect = text("redirect_uri");
    let client: Client;
    try {
      if (await limits.hit(`oauth:authorize:${request.ip}`, MINUTE) > REQUESTS_PER_MINUTE) return reply.code(429).type("text/plain; charset=utf-8").send("Too many requests. Try again in a minute.");
      client = await readClient(text("client_id"));
      checkRedirect(client, redirect);
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      return reply.code(400).type("text/plain; charset=utf-8").send(`Qualnexa could not connect this app. ${error.message}`);
    }

    const fail = (error: string, description: string) => reply.redirect(answerUrl(redirect, issuer, text("state"), { error, error_description: description }));
    if (text("response_type") !== "code") return fail("unsupported_response_type", "Only code is supported.");
    if (text("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(text("code_challenge"))) return fail("invalid_request", "PKCE with S256 is required.");
    if (text("resource") && text("resource").replace(/\/$/, "") !== `${issuer}/api/mcp`) return fail("invalid_target", "Unknown resource.");
    const scopes = askedScopes(text("scope"));
    if (scopes.length === 0) return fail("invalid_scope", "None of those permissions exists here.");
    if (text("state").length > 2_000) return fail("invalid_request", "The state is too long.");

    const sealed = createRequest({ clientId: text("client_id"), client, redirect, challenge: text("code_challenge"), state: text("state") || undefined, scopes });
    return reply.header("Cache-Control", "no-store").redirect(`${web}/#/connect-app/${sealed}`);
  });

  // The page where a signed-in person sees who asks, and answers.
  app.post("/api/oauth/request", async (request, reply) => {
    const pending = readRequest(sealedOf(request));
    if (!pending || !request.account) return reply.code(410).send({ message: "This request expired. Connect again from your AI app." });
    const url = new URL(pending.redirect);
    return { name: pending.name, returnsTo: url.protocol === "https:" ? url.hostname : url.protocol === "http:" ? "this computer" : `the ${url.protocol.slice(0, -1)} app of this computer`, scopes: pending.scopes, host: pending.host, has: await scopesNow(pending, request.account.id) };
  });

  app.post("/api/oauth/decision", async (request, reply) => {
    const pending = readRequest(sealedOf(request));
    if (!pending || !request.account) return reply.code(410).send({ message: "This request expired. Connect again from your AI app." });
    const { issuer } = await base();
    const said = request.body as { allow?: unknown; source?: unknown };
    const allowed = said.allow === true;
    if (!allowed) {
      await noteApp(request, "APP_REFUSED", pending.name, "refuse");
      return { redirect: answerUrl(pending.redirect, issuer, pending.state, { error: "access_denied" }) };
    }
    const { code, action, added, removed } = await allow(pending, request.account.id, said.source === true);
    await noteApp(request, action === "PERMISSIONS_CHANGED" ? "APP_ACCESS_CHANGED" : "APP_CONNECTED", pending.name, OPERATIONS[action], writeScopes(added) || undefined, removed.length > 0 ? `removed ${writeScopes(removed)}` : undefined);
    return { redirect: answerUrl(pending.redirect, issuer, pending.state, { code }) };
  });

  app.get("/api/oauth/connections", async (request) => {
    const { issuer } = await base();
    return { url: `${issuer}/api/mcp`, connections: request.account ? await listConnections(request.account.id) : [] };
  });

  app.delete("/api/oauth/connections/:id", async (request, reply) => {
    const name = request.account && await revokeConnection((request.params as { id: string }).id, request.account.id);
    if (name) await noteApp(request, "APP_DISCONNECTED", name, "disconnect");
    return reply.code(204).send();
  });

  app.patch("/api/oauth/connections/:id", async (request, reply) => {
    const { source } = (request.body ?? {}) as { source?: unknown };
    if (typeof source !== "boolean") return reply.code(400).send({ message: "Say if it may read the code of the tests." });
    const name = request.account && await changeSourceAccess((request.params as { id: string }).id, request.account.id, source);
    if (!name) return reply.code(404).send({ message: "This app is not connected." });
    await noteApp(request, "APP_ACCESS_CHANGED", name, source ? "allow_code" : "stop_code", SOURCE_SCOPE);
    return reply.code(204).send();
  });

  void app.register(async (scope) => {
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 32_768 }, (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));

    scope.post("/api/oauth/token", async (request, reply) => {
      void reply.header("Cache-Control", "no-store");
      const body = (request.body ?? {}) as Record<string, unknown>;
      const text = (name: string) => (typeof body[name] === "string" ? body[name] : "");
      try {
        const clientId = text("client_id");
        if (!clientId) throw new OAuthError("invalid_client", "client_id is required.");
        const { issuer } = await base();
        const resource = `${issuer}/api/mcp`;
        if (text("resource") && text("resource").replace(/\/$/, "") !== resource) throw new OAuthError("invalid_target", "Unknown resource.");
        let tokens;
        switch (text("grant_type")) {
          case "authorization_code": tokens = await exchangeCode({ code: text("code"), clientId, redirect: text("redirect_uri"), verifier: text("code_verifier"), resource }); break;
          case "refresh_token": tokens = await renew({ refresh: text("refresh_token"), clientId, resource }); break;
          default: throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
        }
        return { ...tokens, token_type: "Bearer" };
      } catch (error) {
        return refuse(reply, error);
      }
    });
  });

  const noStream = async (_request: FastifyRequest, reply: FastifyReply) => reply.code(405).header("Allow", "POST").send({ message: "Use POST." });
  app.get("/api/mcp", noStream);
  app.delete("/api/mcp", noStream);

  app.post("/api/mcp", { bodyLimit: 262_144 }, async (request, reply) => {
    const { issuer, web } = await base();
    const requestId = randomUUID();
    reply.header("X-Request-Id", requestId);
    const metadata = `${issuer}/.well-known/oauth-protected-resource/api/mcp`;
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    const access = token ? await resolveAccess(token, `${issuer}/api/mcp`) : "no_token";
    if (typeof access === "string") {
      if (token) request.log.info({ mcpRequest: requestId, reason: access }, "mcp access refused");
      return reply.code(401)
        .header("WWW-Authenticate", `Bearer ${token ? 'error="invalid_token", ' : ""}resource_metadata="${metadata}", scope="${writeScopes(BASIC_SCOPES)}"`)
        .send({ error: token ? "invalid_token" : "unauthorized", error_description: "Connect this app to Qualnexa." });
    }

    const visit: Visit = { access, protocol: "", requestId, log: request.log };
    // Each generation is answered by its own code. The SDK tells them apart: the new one brings its version inside every request.
    const incoming = webRequest(request, `${issuer}/api/mcp`);
    if (await isLegacyRequest(incoming, request.body)) return answerLegacy(request, reply, gate, visit, { web, version: VERSION });

    // A page of another site, in a browser. Apps do not say an origin.
    const { origin } = request.headers;
    if (origin && /^https?:/i.test(origin) && !allowedOrigins(await readConfig()).includes(origin)) return reply.code(403).send({ error: "forbidden_origin", error_description: "Request refused: unknown origin." });

    visit.protocol = String(request.headers["mcp-protocol-version"] ?? "").slice(0, 20);
    const answer = await modern(incoming, request.body, { visit, web });
    if (visit.needs) {
      return reply.code(403)
        .header("WWW-Authenticate", `Bearer error="insufficient_scope", scope="${writeScopes([...access.scopes, visit.needs])}", resource_metadata="${metadata}", error_description="${scopeMessage(visit.needs)}"`)
        .send({ error: "insufficient_scope", error_description: scopeMessage(visit.needs) });
    }
    const type = answer.headers.get("content-type");
    if (type) reply.type(type);
    return reply.code(answer.status).send(await answer.text());
  });
}

const OPERATIONS: Record<ConsentAction, string> = { CONNECTED: "connect", CONNECTED_AGAIN: "connect_again", PERMISSIONS_CHANGED: "change_permissions", DISCONNECTED: "disconnect" };

/** Only what the protocol reads: the token stays out. */
function webRequest(request: FastifyRequest, url: string): Request {
  const headers = new Headers({ "content-type": "application/json", accept: request.headers.accept ?? "application/json, text/event-stream" });
  for (const [name, value] of Object.entries(request.headers)) if (name.startsWith("mcp-") && typeof value === "string") headers.set(name, value);
  return new Request(url, { method: "POST", headers, body: JSON.stringify(request.body ?? null) });
}

/** What a person decides about an app. It is done even if it cannot be noted. */
async function noteApp(request: FastifyRequest, kind: SecurityEventKind, client: string, operation: string, scope?: string, detail?: string): Promise<void> {
  try {
    await recordSecurityEvent({ kind, userId: request.account?.id, workspace: request.account?.workspace, detail, app: { client, operation, scope, outcome: kind === "APP_REFUSED" ? "DENIED" : "ALLOWED" } });
  } catch (error) {
    request.log.error({ err: error, kind }, "security event not recorded");
  }
}

function sealedOf(request: FastifyRequest): string {
  const value = (request.body as { request?: unknown } | undefined)?.request;
  return typeof value === "string" ? value : "";
}

function answerUrl(redirect: string, issuer: string, state: string | undefined, answer: Record<string, string>): string {
  const url = new URL(redirect);
  for (const [key, value] of Object.entries({ ...answer, ...(state ? { state } : {}), iss: issuer })) url.searchParams.set(key, value);
  return url.toString();
}
