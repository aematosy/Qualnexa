import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import Fastify, { type FastifyInstance } from "fastify";

import type { AccountConfig } from "../core/accounts/account-config.js";
import { all, run } from "../infrastructure/persistence/database.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { redactUrl } from "./auth-guard.js";
import { mcpRoutes } from "./mcp-routes.js";

const HOME = "https://qualnexa.test";
const RETURN = "http://127.0.0.1:4100/callback";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let app: FastifyInstance;

beforeEach(async () => {
  database = await useTempDatabase();
  for (const id of ["ana", "bob"]) await run("INSERT INTO users (id, email, name, role, status, created_at, workspace_id) VALUES (?, ?, ?, 'MEMBER', 'ACTIVE', ?, 'initial')", id, `${id}@team.test`, id, new Date().toISOString());
  app = Fastify();
  app.addHook("onRequest", async (request) => { if (request.headers["x-user"]) request.account = { id: request.headers["x-user"] } as typeof request.account; });
  mcpRoutes(app, async () => ({ publicUrl: HOME, frontendUrl: HOME }) as AccountConfig);
});
afterEach(async () => {
  await app.close();
  await database.dispose();
});

async function register(redirects = ["http://127.0.0.1:9000/callback"]) {
  return app.inject({ method: "POST", url: "/api/oauth/register", payload: { client_name: "Claude", redirect_uris: redirects } });
}

function authorize(client: string, extra: Record<string, string> = {}) {
  return app.inject({ method: "GET", url: "/api/oauth/authorize", query: { client_id: client, redirect_uri: RETURN, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "st", resource: `${HOME}/api/mcp`, ...extra } });
}

function token(fields: Record<string, string>) {
  return app.inject({ method: "POST", url: "/api/oauth/token", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(fields).toString() });
}

function mcp(access: string, method: string, params: object = {}) {
  return app.inject({ method: "POST", url: "/api/mcp", headers: { authorization: `Bearer ${access}` }, payload: { jsonrpc: "2.0", id: 1, method, params } });
}

async function connect() {
  const client = (await register()).json().client_id as string;
  const page = (await authorize(client)).headers.location as string;
  const request = page.split("/#/connect-app/")[1];
  const seen = await app.inject({ method: "POST", url: "/api/oauth/request", headers: { "x-user": "ana" }, payload: { request } });
  assert.deepEqual(seen.json(), { name: "Claude", returnsTo: "this computer", scopes: ["mcp:projects:read", "mcp:runs:read", "mcp:reports:read", "mcp:artifacts:read"] });
  const decision = await app.inject({ method: "POST", url: "/api/oauth/decision", headers: { "x-user": "ana" }, payload: { request, allow: true } });
  const back = new URL(decision.json().redirect);
  assert.equal(`${back.origin}${back.pathname}`, RETURN);
  assert.deepEqual([back.searchParams.get("state"), back.searchParams.get("iss")], ["st", HOME]);
  const code = back.searchParams.get("code") as string;
  const grant = { grant_type: "authorization_code", client_id: client, code, redirect_uri: RETURN, code_verifier: VERIFIER };
  return { client, grant };
}

test("an app connects with the permission of a person, reads and is disconnected", async () => {
  const refused = await app.inject({ method: "POST", url: "/api/mcp", payload: { jsonrpc: "2.0", id: 1, method: "ping" } });
  assert.equal(refused.statusCode, 401);
  assert.match(String(refused.headers["www-authenticate"]), /resource_metadata="https:\/\/qualnexa\.test\/\.well-known\/oauth-protected-resource\/api\/mcp"/);

  const { grant } = await connect();
  assert.equal((await token({ ...grant, code_verifier: "x".repeat(50) })).json().error, "invalid_grant");
  const answer = await token(grant);
  assert.equal(answer.statusCode, 200, answer.body);
  assert.equal((await token(grant)).json().error, "invalid_grant", "a code works once");
  const { access_token: access } = answer.json();

  const started = (await mcp(access, "initialize", { protocolVersion: "2025-06-18" })).json().result;
  assert.equal(started.protocolVersion, "2025-06-18");
  assert.match(started.instructions, /https:\/\/qualnexa\.test\/#\/reports\//);
  assert.equal((await mcp(access, "initialize", { protocolVersion: "2099-01-01" })).json().result.protocolVersion, "2025-11-25");
  const { tools } = (await mcp(access, "tools/list")).json().result;
  assert.equal(tools.length, 11, "all but the code of the tests");
  assert.ok(tools.every((tool: any) => tool.annotations.readOnlyHint && tool.inputSchema.type === "object"));
  const called = (await mcp(access, "tools/call", { name: "list_executions", arguments: { limit: 5 } })).json().result;
  assert.equal(called.isError, false, JSON.stringify(called));
  assert.equal((await mcp(access, "tools/call", { name: "get_execution", arguments: {} })).json().result.isError, true);
  assert.equal((await mcp(access, "tools/call", { name: "delete_everything" })).json().error.code, -32602);
  assert.equal((await mcp(access, "server/discover")).json().error.code, -32601);
  assert.equal((await app.inject({ method: "POST", url: "/api/mcp", headers: { authorization: `Bearer ${access}` }, payload: { jsonrpc: "2.0", method: "notifications/initialized" } })).statusCode, 202);

  const list = async (user: string) => (await app.inject({ method: "GET", url: "/api/oauth/connections", headers: { "x-user": user } })).json().connections;
  const [mine] = await list("ana");
  assert.deepEqual([mine.name, (await list("bob")).length], ["Claude", 0]);
  await app.inject({ method: "DELETE", url: `/api/oauth/connections/${mine.id}`, headers: { "x-user": "bob" } });
  assert.equal((await mcp(access, "ping")).statusCode, 200, "nobody else can disconnect it");
  await app.inject({ method: "DELETE", url: `/api/oauth/connections/${mine.id}`, headers: { "x-user": "ana" } });
  assert.equal((await mcp(access, "ping")).statusCode, 401);
});

test("the access is renewed, and an old renewal used again ends it", async () => {
  const { client, grant } = await connect();
  const first = (await token(grant)).json();
  const renew = (refresh: string) => token({ grant_type: "refresh_token", client_id: client, refresh_token: refresh });
  const second = (await renew(first.refresh_token)).json();
  assert.notEqual(second.refresh_token, first.refresh_token);
  assert.equal((await renew(first.refresh_token)).json().refresh_token, second.refresh_token, "two at once get the same");
  await run("UPDATE app_connections SET renewed_at = ?", new Date(Date.now() - 120_000).toISOString());
  assert.equal((await renew(first.refresh_token)).json().error, "invalid_grant");
  assert.equal((await all("SELECT id FROM app_connections")).length, 0);
  assert.equal((await mcp(second.access_token, "ping")).statusCode, 401);
});

test("an account that is turned off takes its apps with it", async () => {
  const { grant } = await connect();
  const { access_token: access } = (await token(grant)).json();
  assert.equal((await mcp(access, "ping")).statusCode, 200);
  await run("UPDATE users SET status = 'DISABLED' WHERE id = 'ana'");
  assert.equal((await mcp(access, "ping")).statusCode, 401);
});

test("nobody is sent to an address that the app did not register", async () => {
  for (const address of ["http://evil.test/cb", "javascript:alert(1)", "https://a.test/#x"]) assert.equal((await register([address])).json().error, "invalid_redirect_uri");
  const client = (await register(["https://claude.ai/api/mcp/auth_callback"])).json().client_id as string;
  assert.equal((await authorize(client, { redirect_uri: "https://evil.test/api/mcp/auth_callback" })).statusCode, 400);
  assert.equal((await authorize(`${client}x`)).statusCode, 400);
  const plain = await authorize(client, { redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge_method: "plain" });
  assert.match(String(plain.headers.location), /^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?error=invalid_request/);
  const forged = await app.inject({ method: "POST", url: "/api/oauth/decision", headers: { "x-user": "ana" }, payload: { request: client, allow: true } });
  assert.equal(forged.statusCode, 410, "one kind of seal is not another");
  assert.equal(redactUrl("/api/oauth/authorize?state=secret"), "/api/oauth/authorize?[redacted]");
});
