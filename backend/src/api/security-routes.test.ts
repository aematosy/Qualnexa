import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";

import { AccountService } from "../core/accounts/account-service.js";
import { readAccountConfig } from "../core/accounts/account-config.js";
import { forgetOldSecurityEvents, listSecurityEvents, recordSecurityEvent, type SecurityEvent } from "../core/accounts/security-events.js";
import { LimitReachedError } from "../core/workspaces/limits.js";
import { INITIAL_WORKSPACE, newWorkspace } from "../core/workspaces/workspace.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { installAuthGuard } from "./auth-guard.js";
import { authRoutes } from "./auth-routes.js";
import { oauthRoutes } from "./oauth-routes.js";
import { securityRoutes } from "./security-routes.js";

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let app: FastifyInstance;
beforeEach(async () => { database = await useTempDatabase(); });
afterEach(async () => { await app?.close(); await database.dispose(); });

/** Each `code` is the email of who signs in at the provider. */
const provider = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("/token")) return Response.json({ access_token: (init?.body as URLSearchParams).get("code") });
  const email = new Headers(init?.headers).get("authorization")?.slice(7) ?? "";
  return Response.json({ sub: email, email, email_verified: true, name: email });
}) as typeof fetch;

test("what each person does is noted, in their space; the owner also knows who came in and what was refused", async () => {
  const config = () => readAccountConfig({ FRONTEND_URL: "http://app.test", QUALNEXA_OPEN_SIGNUP: "true", GOOGLE_CLIENT_ID: "i", GOOGLE_CLIENT_SECRET: "s" });
  const accounts = new AccountService(config);
  app = Fastify();
  await app.register(cookie);
  installAuthGuard(app, accounts);
  await authRoutes(app, accounts);
  await oauthRoutes(app, accounts, provider);
  await securityRoutes(app);
  app.post("/api/full", async () => { throw new LimitReachedError("Your space can have 5 projects."); });

  const enter = async (email: string) => {
    const start = await app.inject({ url: "/api/auth/oauth/google/start" });
    const state = new URL(String(start.headers.location)).searchParams.get("state") ?? "";
    const back = await app.inject({ url: `/api/auth/oauth/google/callback?code=${encodeURIComponent(email)}&state=${state}`, cookies: { qnx_oauth_state: state } });
    return { qnx_session: back.cookies.find((item) => item.name === "qnx_session")?.value ?? "" };
  };
  const events = async (cookies: Record<string, string>) => ((await app.inject({ url: "/api/security/events", cookies })).json() as { events: SecurityEvent[] }).events;

  const ana = await enter("ana@one.test");
  const bob = await enter("bob@two.test");
  await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "typed-by-mistake", password: "a-secret-password" } });
  for (let index = 0; index < 3; index += 1) assert.equal((await app.inject({ method: "POST", url: "/api/full", cookies: bob })).statusCode, 409);

  const bobs = await events(bob);
  assert.deepEqual(bobs.map((event) => event.kind).sort(), ["ACCOUNT_CREATED", "LIMIT_REACHED", "SIGN_IN"]);
  assert.ok(bobs.every((event) => event.own && event.person === "bob@two.test"));

  const anas = await events(ana);
  assert.deepEqual(anas.filter((event) => !event.own).map((event) => event.kind).sort(), ["ACCOUNT_CREATED", "LIMIT_REACHED", "SIGN_IN_FAILED"]);
  assert.doesNotMatch(JSON.stringify(anas), /typed-by-mistake|a-secret/);
  assert.equal((await app.inject({ url: "/api/security/events" })).statusCode, 401);
});

test("they are read in pages, and forgotten after 90 days", async () => {
  const scope = { workspace: INITIAL_WORKSPACE, owner: false };
  const day = (days: number) => new Date(Date.now() - days * 86_400_000);
  for (let index = 0; index < 60; index += 1) await recordSecurityEvent({ kind: "SIGN_IN", workspace: INITIAL_WORKSPACE }, day(1));
  await recordSecurityEvent({ kind: "SIGN_IN", workspace: INITIAL_WORKSPACE }, day(91));
  await recordSecurityEvent({ kind: "ACCOUNT_CREATED", workspace: newWorkspace() });

  const first = await listSecurityEvents(scope);
  const second = await listSecurityEvents(scope, first.next);
  assert.deepEqual([first.events.length, second.events.length, second.next], [50, 11, undefined]);
  assert.equal(new Set([...first.events, ...second.events].map((event) => event.id)).size, 61);
  await forgetOldSecurityEvents(new Date());
  assert.equal((await listSecurityEvents(scope, first.next)).events.length, 10);
});
