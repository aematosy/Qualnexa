import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import Fastify, { type FastifyInstance } from "fastify";

import type { AccountConfig } from "../core/accounts/account-config.js";
import { createAccount, type Account } from "../core/accounts/account-store.js";
import { clientReader } from "../core/connections/client-identity.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";
import { all, run } from "../infrastructure/persistence/database.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { mcpRoutes } from "./mcp-routes.js";

/** One app is one connection, however many times it asks. */

const HOME = "https://qualnexa.test";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const BASIC = "mcp:projects:read mcp:runs:read mcp:reports:read mcp:artifacts:read";
const ALL = `${BASIC} mcp:source:read`;
const CIMD = "https://claude.test/oauth/client";

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let app: FastifyInstance;
let ana: Account;
beforeEach(async () => {
  database = await useTempDatabase();
  ana = await createAccount({ email: "ana@one.test", name: "Ana", workspace: INITIAL_WORKSPACE, role: "ADMIN", owner: true, verified: true });
  app = Fastify();
  app.addHook("onRequest", async (request) => { request.account = ana; });
  mcpRoutes(app, async () => ({ publicUrl: HOME, frontendUrl: HOME }) as AccountConfig, {
    readClient: clientReader(async () => Response.json({ client_id: CIMD, client_name: "Claude Code", redirect_uris: ["http://localhost/callback"] })),
  });
});
afterEach(async () => { await app.close(); await database.dispose(); });

const register = async (name: string, redirect: string) => (await app.inject({ method: "POST", url: "/api/oauth/register", payload: { client_name: name, redirect_uris: [redirect] } })).json().client_id as string;
const token = async (fields: Record<string, string>) => (await app.inject({ method: "POST", url: "/api/oauth/token", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(fields).toString() })).json();

async function ask(client: string, redirect: string, scope = BASIC) {
  const page = await app.inject({ url: "/api/oauth/authorize", query: { client_id: client, redirect_uri: redirect, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", scope } });
  const request = String(page.headers.location).split("/#/connect-app/")[1];
  return { request, shown: (await app.inject({ method: "POST", url: "/api/oauth/request", payload: { request } })).json() };
}
async function signIn(client: string, redirect: string, scope = BASIC, source = false) {
  const { request } = await ask(client, redirect, scope);
  const decision = await app.inject({ method: "POST", url: "/api/oauth/decision", payload: { request, allow: true, source } });
  const code = new URL(decision.json().redirect).searchParams.get("code") as string;
  return token({ grant_type: "authorization_code", client_id: client, code, redirect_uri: redirect, code_verifier: VERIFIER }) as Promise<{ access_token: string; refresh_token: string; scope: string }>;
}
const connections = async () => (await app.inject({ url: "/api/oauth/connections" })).json().connections as { id: string; name: string; registration: string; host?: string; source: boolean; sessions: number; scopes: string[]; history: { action: string; scopes: string[] }[] }[];
const source = async (access: string) => (await app.inject({ method: "POST", url: "/api/mcp", headers: { authorization: `Bearer ${access}` }, payload: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).json().result?.tools.some((item: { name: string }) => item.name === "get_test_source") as boolean | undefined;

test("CIMD is announced first and DCR stays for whoever does not have it", async () => {
  const server = (await app.inject({ url: "/.well-known/oauth-authorization-server" })).json();
  assert.equal(server.client_id_metadata_document_supported, true);
  assert.equal(server.registration_endpoint, `${HOME}/api/oauth/register`);
  const { shown } = await ask(CIMD, "http://localhost:5000/callback");
  assert.deepEqual([shown.name, shown.host, shown.has], ["Claude Code", "claude.test", undefined]);
  const { access_token: access, refresh_token: refresh } = await signIn(CIMD, "http://localhost:5000/callback");
  assert.equal(await source(access), false);
  assert.ok((await token({ grant_type: "refresh_token", client_id: CIMD, refresh_token: refresh })).access_token);
});

test("asking for more changes the same connection, and what was decided stays written", async () => {
  const [redirect, client] = ["http://127.0.0.1:4000/cb", await register("Codex", "http://127.0.0.1:4000/cb")];
  const first = await signIn(client, redirect);
  const [before] = await connections();

  const { shown } = await ask(client, redirect, ALL);
  assert.deepEqual([shown.has, shown.scopes], [BASIC.split(" "), ALL.split(" ")]);
  // It registers again from another port, as it does each time that it signs in.
  const other = "http://127.0.0.1:4999/cb";
  const more = await signIn(await register("Codex", other), other, ALL, true);
  const now = await connections();
  assert.equal(now.length, 1);
  assert.deepEqual([now[0]?.id, now[0]?.source, now[0]?.history.map((item) => item.action)], [before?.id, true, ["PERMISSIONS_CHANGED", "CONNECTED"]]);
  assert.deepEqual([more.scope, await source(more.access_token)], [ALL, true]);
  assert.equal(await source(first.access_token), false, "what did not ask for it does not get it");

  const noted = await all<{ kind: string; operation: string; scope: string }>("SELECT kind, operation, scope FROM security_events ORDER BY created_at, id");
  assert.deepEqual(noted.map((item) => [item.kind, item.operation, item.scope]).sort(), [["APP_ACCESS_CHANGED", "change_permissions", "mcp:source:read"], ["APP_CONNECTED", "connect", BASIC]]);

  // Asking again without saying yes to the code takes it away; not asking for it leaves it.
  await signIn(client, redirect);
  assert.equal((await connections())[0]?.source, true);
  await signIn(client, redirect, ALL, false);
  assert.equal((await connections())[0]?.source, false);
  assert.equal(await source(more.access_token), false, "at once");
});

test("two computers share the connection: one does not throw the other out, and disconnecting ends both", async () => {
  const one = await signIn(CIMD, "http://localhost:5000/callback");
  const two = await signIn(CIMD, "http://localhost:6000/callback");
  const renewed = await token({ grant_type: "refresh_token", client_id: CIMD, refresh_token: one.refresh_token });
  assert.deepEqual([await source(renewed.access_token), await source(two.access_token), (await connections()).length], [false, false, 1]);
  assert.equal((await connections())[0]?.sessions, 2);
  const id = (await connections())[0]?.id ?? "";
  await app.inject({ method: "DELETE", url: `/api/oauth/connections/${id}` });
  assert.deepEqual([await source(renewed.access_token), await source(two.access_token), (await connections()).length], [undefined, undefined, 0]);
  assert.equal((await token({ grant_type: "refresh_token", client_id: CIMD, refresh_token: two.refresh_token })).error, "invalid_grant");

  // It comes back with what is allowed now, and remembers what was decided before.
  await signIn(CIMD, "http://localhost:7000/callback", "mcp:runs:read");
  const [again] = await connections();
  assert.deepEqual([again?.id, again?.scopes, again?.history.map((item) => item.action)], [id, ["mcp:runs:read"], ["CONNECTED", "DISCONNECTED", "CONNECTED_AGAIN", "CONNECTED"]]);
  assert.equal(await source(two.access_token), undefined);
});

test("an app that registered itself and now has its own address keeps its connection; a different one is another", async () => {
  const before = "http://localhost:4100/callback";
  await signIn(await register("Claude Code (qualnexa)", before), before);
  const id = (await connections())[0]?.id ?? "";
  await signIn(CIMD, "http://localhost:5000/callback");
  const [moved, ...rest] = await connections();
  assert.deepEqual([moved?.id, moved?.registration, moved?.host, rest.length], [id, "CIMD", "claude.test", 0]);
  await signIn(await register("Codex", before), before);
  assert.equal((await connections()).length, 2);
  // Another one that says the same name does not get into the one that proved it.
  await signIn(await register("Claude Code", before), before);
  assert.equal((await connections()).length, 3);
  // When the one that proved it returns, there is one row again, with the history of both and without more permissions.
  const written = (await connections()).filter((item) => item.name === "Claude Code").reduce((sum, item) => sum + item.history.length, 0);
  await signIn(CIMD, "http://localhost:5001/callback");
  const joined = (await connections()).filter((item) => item.name === "Claude Code");
  assert.deepEqual(joined.map((item) => [item.id, item.registration, item.source, item.history.length]), [[id, "CIMD", false, written + 1]]);
});

test("a code that was not allowed for its connection any more is not changed for access", async () => {
  const { request } = await ask(CIMD, "http://localhost:5000/callback");
  const decision = await app.inject({ method: "POST", url: "/api/oauth/decision", payload: { request, allow: true } });
  await run("UPDATE app_grants SET revoked_at = ?", new Date().toISOString());
  const code = new URL(decision.json().redirect).searchParams.get("code") as string;
  assert.equal((await token({ grant_type: "authorization_code", client_id: CIMD, code, redirect_uri: "http://localhost:5000/callback", code_verifier: VERIFIER })).error, "invalid_grant");
});
