import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import Fastify, { type FastifyInstance } from "fastify";

import type { AccountConfig } from "../core/accounts/account-config.js";
import { createAccount, type Account } from "../core/accounts/account-store.js";
import { saveAnalysis } from "../core/ai/ai-store.js";
import { appendLogEntries } from "../core/execution/execution-log-store.js";
import { saveExecutionJob } from "../core/execution/execution-store.js";
import type { ExecutionJob } from "../core/execution/model.js";
import { registerCiProject } from "../core/project/ci-project.js";
import { saveProject } from "../core/project/project-store.js";
import { INITIAL_WORKSPACE, newWorkspace, type WorkspaceId } from "../core/workspaces/workspace.js";
import { all, run } from "../infrastructure/persistence/database.js";
import { LIMITS } from "../mcp/rate-limits.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { mcpRoutes } from "./mcp-routes.js";
import { securityRoutes } from "./security-routes.js";

/** Two people with their own space each, asking by MCP like an app does: with OAuth, a token and nothing else. */

const HOME = "https://qualnexa.test";
const RETURN = "http://127.0.0.1:4100/callback";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const MODERN = "2026-07-28";
const BASIC = "mcp:projects:read mcp:runs:read mcp:reports:read mcp:artifacts:read";
const CODE = "expect(total).toBe(42)";
const SECRET = "sk-ant-0123456789abcdefghij";

type Who = "ana" | "bob";
interface Seed { project: string; run: string; test: string; mark: string }

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let app: FastifyInstance;
let folder: string;
const people = {} as Record<Who, Account>;
const seeds = {} as Record<Who, Seed>;
const logged: string[] = [];

async function seed(who: Who, workspace: WorkspaceId): Promise<Seed> {
  const mark = `${who.toUpperCase()}-ONLY`;
  const location = join(folder, who);
  await mkdir(join(location, "tests"), { recursive: true });
  await writeFile(join(location, "tests/cart.spec.ts"), `import { test, expect } from "x";\ntest("adds ${mark}", async () => {\n  const total = 41;\n  ${CODE};\n});\n`);
  const base = await registerCiProject(workspace, `shop ${mark}`);
  const id = `${who}-test`;
  await saveProject(workspace, {
    ...base, source: { type: "LOCAL", location },
    testCatalog: { labels: [], selectors: [], testCount: 1, containers: [{ id: "c", name: "cart", path: "tests/cart.spec.ts", tests: [{ id, name: `adds ${mark}`, path: "tests/cart.spec.ts", line: 2, labels: [] }] }] },
  } as unknown as Parameters<typeof saveProject>[1]);

  const message = `Expected 42 (${mark})\n  3 |   const total = 41;\n> 4 |   ${CODE};\n    |   ^\n    at ${location}/tests/cart.spec.ts:4:3\nAuthorization: Bearer ${"t".repeat(30)}`;
  const at = new Date().toISOString();
  await saveExecutionJob({
    id: `${who}-run`, planId: "p", projectId: base.id, projectName: base.name, frameworks: ["playwright"], status: "FAILED", lifecycleStatus: "COMPLETED", trigger: "MANUAL", createdAt: at, finishedAt: at,
    command: `cd ${location} && npx playwright test`,
    result: {
      total: 1, passed: 0, failed: 1, skipped: 0, flaky: 0, source: "JUnit",
      tests: [{ id: "t", catalogTestId: id, name: `adds ${mark}`, suite: "cart", status: "FAILED", failureMessage: message, tags: [] }],
      failures: [{ testId: "t", testName: `adds ${mark}`, suite: "cart", category: "ASSERTION", message }],
    },
    artifacts: [],
  } as unknown as ExecutionJob);
  // A test that turns, always with another duration.
  for (const [index, status] of (["PASSED", "FAILED", "PASSED"] as const).entries()) {
    const before = new Date(Date.now() - (4 - index) * 3_600_000).toISOString();
    await saveExecutionJob({
      id: `${who}-before-${index}`, planId: "p", projectId: base.id, projectName: base.name, frameworks: ["playwright"], status, lifecycleStatus: "COMPLETED", trigger: "MANUAL", createdAt: before, startedAt: before, finishedAt: before, artifacts: [],
      result: {
        total: 1, passed: status === "PASSED" ? 1 : 0, failed: status === "FAILED" ? 1 : 0, skipped: 0, flaky: 0, source: "JUnit",
        tests: [{ id: "t", catalogTestId: id, name: `adds ${mark}`, suite: "cart", status, durationMs: 1_000 + index, ...(status === "FAILED" ? { failureMessage: message } : {}), tags: [] }],
        failures: status === "FAILED" ? [{ testId: "t", testName: `adds ${mark}`, suite: "cart", category: "ASSERTION", message }] : [],
      },
    } as unknown as ExecutionJob, Date.parse(before));
  }
  appendLogEntries(`${who}-run`, [`running ${mark}`, `> 4 |   ${CODE};`, `see ${location}/tests/cart.spec.ts`, `API_TOKEN=${SECRET}`].map((text) => ({ stream: "stdout" as const, text })));
  await saveAnalysis(workspace, {
    id: `${who}-analysis`, kind: "execution", subject: `${who}-run`, status: "COMPLETED", createdAt: at, provider: "p", model: "m",
    result: { summary: `The total is wrong ${mark}`, risk: "HIGH", findings: [{ test: `adds ${mark}`, catalogTestId: id, verdict: "TEST_BUG", confidence: 1, rootCause: `The line \`${CODE}\` expects another value`, evidence: [CODE], suggestedFix: `Write ${CODE}`, owner: "QA" }], nextSteps: [CODE] },
  } as unknown as Parameters<typeof saveAnalysis>[1]);
  return { project: base.id, run: `${who}-run`, test: id, mark };
}

before(async () => {
  database = await useTempDatabase();
  folder = await mkdtemp(join(tmpdir(), "qnx-mcp-"));
  people.ana = await createAccount({ email: "ana@one.test", name: "Ana", workspace: INITIAL_WORKSPACE, role: "ADMIN", owner: true, verified: true });
  people.bob = await createAccount({ email: "bob@two.test", name: "Bob", workspace: newWorkspace(), role: "ADMIN", verified: true });
  for (const who of ["ana", "bob"] as const) seeds[who] = await seed(who, people[who].workspace);
});
beforeEach(async () => {
  await app?.close();
  await run("DELETE FROM security_events");
  logged.length = 0;
  // Everything that the server writes, as in production.
  app = Fastify({ logger: { level: "trace", stream: { write: (line: string) => { logged.push(line); } } } });
  app.addHook("onRequest", async (request) => { const who = request.headers["x-user"] as Who | undefined; if (who) request.account = people[who]; });
  mcpRoutes(app, async () => ({ publicUrl: HOME, frontendUrl: HOME }) as AccountConfig);
  await securityRoutes(app);
});
after(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
  await database.dispose();
});

const form = (fields: Record<string, string>) => app.inject({ method: "POST", url: "/api/oauth/token", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(fields).toString() });

/** The whole way of an app: it registers, the person says yes, and it changes the code for a token. */
async function connect(who: Who, { scope, source = false, name = "Claude" }: { scope?: string; source?: boolean; name?: string } = {}) {
  const client = (await app.inject({ method: "POST", url: "/api/oauth/register", payload: { client_name: name, redirect_uris: [RETURN] } })).json().client_id as string;
  const page = await app.inject({ url: "/api/oauth/authorize", query: { client_id: client, redirect_uri: RETURN, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", ...(scope ? { scope } : {}) } });
  const request = String(page.headers.location).split("/#/connect-app/")[1];
  const decision = await app.inject({ method: "POST", url: "/api/oauth/decision", headers: { "x-user": who }, payload: { request, allow: true, source } });
  const code = new URL(decision.json().redirect).searchParams.get("code") as string;
  const answer = await form({ grant_type: "authorization_code", client_id: client, code, redirect_uri: RETURN, code_verifier: VERIFIER });
  return { client, ...answer.json() as { access_token: string; refresh_token: string; scope: string } };
}

const legacy = (token: string, method: string, params: object = {}, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url: "/api/mcp", headers: { authorization: `Bearer ${token}`, ...headers }, payload: { jsonrpc: "2.0", id: 1, method, params } });

function modern(token: string, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}, version = MODERN) {
  return app.inject({
    method: "POST", url: "/api/mcp",
    headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "mcp-protocol-version": version, "mcp-method": method, ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}), ...headers },
    payload: { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } } } },
  });
}

const ERAS = { modern, legacy } as const;
type Era = keyof typeof ERAS;
const call = (era: Era, token: string, name: string, args: object = {}) => ERAS[era](token, "tools/call", { name, arguments: args });
const events = async (who: Who, query = "") => (await app.inject({ url: `/api/security/events?source=apps${query}`, headers: { "x-user": who } })).json() as {
  events: { kind: string; person?: string; detail?: string; targetName?: string; app: Record<string, unknown> }[]; facets: { clients: string[]; operations: string[] };
};

test("2026-07-28: discover, list and call, without handshake nor session", async () => {
  const { access_token: token } = await connect("ana");
  const found = await modern(token, "server/discover");
  assert.equal(found.statusCode, 200, found.body);
  assert.deepEqual(found.json().result.supportedVersions, [MODERN]);
  assert.equal(found.headers["mcp-session-id"], undefined);

  const { tools, ttlMs, cacheScope, resultType, nextCursor, _meta } = (await modern(token, "tools/list")).json().result;
  assert.deepEqual([tools.length, cacheScope, resultType, nextCursor], [11, "private", "complete", undefined]);
  assert.ok(ttlMs > 0);
  assert.equal(_meta["io.modelcontextprotocol/serverInfo"].name, "qualnexa");

  const { result } = (await call("modern", token, "get_execution", { executionId: seeds.ana.run })).json();
  assert.equal(result.isError, false);
  assert.match(result.content[0].text, /ANA-ONLY/);
  assert.equal((await call("modern", token, "delete_everything")).json().error.code, -32602);
});

test("2026-07-28: what does not agree or is not known fails and says so", async () => {
  const { access_token: token } = await connect("ana");
  const future = await modern(token, "tools/list", {}, {}, "2099-01-01");
  assert.equal(future.statusCode, 400);
  assert.deepEqual([future.json().error.code, future.json().error.data.supported], [-32022, [MODERN]]);
  assert.equal((await modern(token, "tools/list", {}, { "mcp-method": "tools/call" })).json().error.code, -32020);
  assert.equal((await modern(token, "tools/call", { name: "list_projects" }, { "mcp-name": "get_test_source" })).json().error.code, -32020);
  assert.equal((await modern(token, "ping")).statusCode, 404, "it does not exist in this version");
  assert.equal((await modern(token, "tools/list", {}, { origin: "https://evil.test" })).statusCode, 403);
  assert.equal((await legacy(token, "tools/list", {}, { "mcp-protocol-version": "2099-01-01" })).statusCode, 400);
  assert.equal((await legacy(token, "tools/list", {}, { "mcp-protocol-version": MODERN })).statusCode, 400, "the new version without what it needs");
  assert.equal((await all("SELECT id FROM security_events WHERE kind = 'APP_CALL'")).length, 0);
});

test("the official client works with the new version and with the earlier one", async () => {
  const { access_token: token } = await connect("ana");
  await app.listen({ port: 0, host: "127.0.0.1" });
  const url = new URL(`http://127.0.0.1:${(app.server.address() as { port: number }).port}/api/mcp`);
  for (const [mode, version] of [["auto", MODERN], ["legacy", "2025-11-25"]] as const) {
    const client = new Client({ name: "official", version: "1" }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    assert.equal(client.getNegotiatedProtocolVersion(), version);
    assert.equal((await client.listTools()).tools.length, 11);
    assert.match(JSON.stringify(await client.callTool({ name: "list_projects", arguments: {} })), /ANA-ONLY/);
    await client.close();
  }
  assert.deepEqual((await events("ana", "&operation=list_projects")).events.map((event) => event.app.protocol).sort(), ["2025-11-25", MODERN]);
});

for (const era of ["modern", "legacy"] as const) {
  test(`${era}: nothing of another space is given, whatever the app writes`, async () => {
    // The widest permission that there is, so that only the space stops him.
    const { access_token: token } = await connect("bob", { scope: `${BASIC} mcp:source:read`, source: true });
    const { ana } = seeds;
    const foreign = { workspaceId: INITIAL_WORKSPACE, userId: people.ana.id };
    const attempts: [string, string, object][] = [
      ["project", "list_executions", { projectId: ana.project }],
      ["run", "get_execution", { executionId: ana.run }],
      ["report", "get_ai_triage", { executionId: ana.run }],
      ["artifact", "get_execution_logs", { executionId: ana.run }],
      ["comparison", "compare_runs", { executionId: ana.run }],
      ["comparison with a base of hers", "compare_runs", { executionId: seeds.bob.run, baseExecutionId: ana.run }],
      ["unstable tests", "find_flaky_tests", { projectId: ana.project }],
      ["slow tests", "find_slow_tests", { projectId: ana.project }],
      ["test", "get_test_history", { projectId: ana.project, catalogTestId: ana.test }],
      ["test by name", "get_test_history", { projectId: ana.project, name: "adds" }],
      ["code", "get_test_source", { projectId: ana.project, catalogTestId: ana.test }],
      ["code of hers in a project of his", "get_test_source", { projectId: seeds.bob.project, catalogTestId: ana.test }],
    ];
    for (const [what, name, args] of attempts) {
      const { result } = (await call(era, token, name, args)).json();
      assert.equal(result.isError, true, what);
      assert.doesNotMatch(JSON.stringify(result), /ANA-ONLY|ana@one|toBe/, what);

      // The same answer as for something that does not exist: it does not confirm that it is there.
      const invented = JSON.parse(JSON.stringify(args).replaceAll(ana.project, "nothing").replaceAll(ana.run, "nothing").replaceAll(ana.test, "nothing")) as object;
      const other = (await call(era, token, name, invented)).json().result.content[0].text as string;
      assert.equal(result.content[0].text.replaceAll(ana.project, "nothing").replaceAll(ana.run, "nothing").replaceAll(ana.test, "nothing"), other, what);
    }
    // Saying of whom does not change anything, and what has no id only brings his own.
    for (const name of ["list_projects", "list_executions", "quality_overview", "search_failures", "find_flaky_tests", "find_slow_tests"]) {
      const { result } = (await call(era, token, name, foreign)).json();
      assert.doesNotMatch(JSON.stringify(result), /ANA-ONLY/, name);
      assert.match(JSON.stringify((await call(era, token, name)).json().result), /BOB-ONLY/, name);
    }

    const denied = (await events("bob", "&outcome=DENIED")).events;
    assert.ok(denied.length >= 7);
    assert.ok(denied.every((event) => event.detail === "not_in_space"));
    assert.equal((await events("ana")).events.length, 0, "and she does not see what he does");
  });

  test(`${era}: without its permission, no tool gives code nor paths of the computer`, async () => {
    const { access_token: token, scope } = await connect("ana");
    assert.equal(scope, BASIC);
    const { ana } = seeds;
    const refused = await call(era, token, "get_test_source", { projectId: ana.project, catalogTestId: ana.test });
    if (era === "modern") {
      assert.equal(refused.statusCode, 403);
      assert.match(String(refused.headers["www-authenticate"]), /error="insufficient_scope", scope="mcp:projects:read mcp:runs:read mcp:reports:read mcp:artifacts:read mcp:source:read"/);
    } else assert.match(refused.json().result.content[0].text, /may not read the code/);
    const names = (await ERAS[era](token, "tools/list")).json().result.tools.map((tool: { name: string }) => tool.name);
    assert.ok(!names.includes("get_test_source"));

    let texts = refused.body;
    for (const [name, args] of [["get_execution", { executionId: ana.run }], ["get_execution_logs", { executionId: ana.run }], ["get_ai_triage", { executionId: ana.run }], ["search_failures", {}], ["quality_overview", {}], ["compare_runs", { executionId: ana.run }], ["find_flaky_tests", {}], ["find_slow_tests", {}], ["list_executions", {}], ["list_projects", {}], ["get_test_history", { projectId: ana.project, catalogTestId: ana.test }]] as const) {
      const { result } = (await call(era, token, name, args)).json();
      assert.equal(result.isError, false, name);
      texts += result.content[0].text;
    }
    assert.match(texts, /"expected": "42"/, "what failed is still said");
    assert.doesNotMatch(texts, /Expected 42 \(/, "but never with its own words");
    assert.ok(!texts.includes(folder) && !texts.includes("const total") && !texts.includes(CODE), texts);
    assert.ok(!texts.includes(SECRET) && !texts.includes("t".repeat(30)), "nor secrets");
  });

  test(`${era}: with it, the code of one's own space, by test and not by path`, async () => {
    const { access_token: token, scope } = await connect("ana", { scope: `${BASIC} mcp:source:read`, source: true });
    assert.equal(scope, `${BASIC} mcp:source:read`);
    const { ana } = seeds;
    const { result } = (await call(era, token, "get_test_source", { projectId: ana.project, catalogTestId: ana.test })).json();
    assert.equal(result.isError, false);
    assert.ok(result.content[0].text.includes(CODE) && !result.content[0].text.includes(folder));
    for (const catalogTestId of ["tests/cart.spec.ts", "../bob/tests/cart.spec.ts", "/etc/passwd"]) {
      assert.equal((await call(era, token, "get_test_source", { projectId: ana.project, catalogTestId })).json().result.isError, true, catalogTestId);
    }
  });
}

test("what changed, what is unstable and what is slow, with its permission each", async () => {
  const { ana } = seeds;
  const { access_token: token } = await connect("ana", { scope: "mcp:runs:read" });
  const ask = async (name: string, args = {}) => JSON.parse((await call("legacy", token, name, args)).json().result.content[0].text as string);
  const compared = await ask("compare_runs", { executionId: ana.run });
  assert.deepEqual([compared.base.id, compared.base.chosen, compared.counts.NEW_FAILURE, compared.tests[0].change, compared.tests[0].error.expected], ["ana-before-2", "last that passed", 1, "NEW_FAILURE", "42"]);
  assert.equal(compared.tests[0].errorDetail, undefined);
  assert.equal((await ask("compare_runs", { executionId: ana.run, baseExecutionId: "ana-before-1" })).counts.STILL_FAILING, 1);
  assert.match((await call("legacy", token, "compare_runs", { executionId: ana.run, baseExecutionId: ana.run })).body, /same run/);
  for (const name of ["find_flaky_tests", "find_slow_tests"]) assert.equal((await call("modern", token, name)).statusCode, 403, name);

  const { access_token: reports } = await connect("ana", { scope: "mcp:reports:read", name: "Cursor" });
  const read = async (name: string) => JSON.parse((await call("modern", reports, name, { projectId: ana.project, days: 7 })).json().result.content[0].text as string);
  const flaky = await read("find_flaky_tests");
  assert.deepEqual([flaky.tests.length, flaky.tests[0].changes, flaky.tests[0].runs, flaky.tests[0].lastFailedExecutionId], [1, 3, 4, ana.run]);
  const slow = await read("find_slow_tests");
  assert.deepEqual([slow.slowest[0].medianMs, slow.slowest[0].runs, slow.slowerThanBefore], [1_001, 2, []]);
  assert.equal((await call("modern", reports, "compare_runs", { executionId: ana.run })).statusCode, 403);

  const target = (await all("SELECT target FROM security_events WHERE operation = 'compare_runs' AND target LIKE '%base:%' ORDER BY target LIMIT 1") as { target: string }[])[0]?.target;
  assert.equal(target, "run:ana-run base:ana-before-1");
});

test("an app gets what it asks for and the person gives, no more", async () => {
  const asked = await connect("ana", { scope: `${BASIC} mcp:source:read offline_access` });
  assert.equal(asked.scope, BASIC, "asking for the code is not enough");
  const few = await connect("ana", { scope: "mcp:projects:read" });
  assert.equal(few.scope, "mcp:projects:read");
  assert.equal((await call("modern", few.access_token, "get_execution", { executionId: seeds.ana.run })).statusCode, 403);
  assert.equal((await call("legacy", few.access_token, "get_execution", { executionId: seeds.ana.run })).json().result.isError, true);
  assert.equal((await connect("ana", { scope: "qualnexa.read" })).scope, BASIC, "the earlier permission does not include the code");
  for (const scope of ["mcp:*", "admin", "full-access", "mcp:runs:execute"]) {
    const client = (await app.inject({ method: "POST", url: "/api/oauth/register", payload: { redirect_uris: [RETURN] } })).json().client_id as string;
    const page = await app.inject({ url: "/api/oauth/authorize", query: { client_id: client, redirect_uri: RETURN, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", scope } });
    assert.match(String(page.headers.location), /error=invalid_scope/, scope);
  }
});

test("the person gives and takes the code from an app at once, and only from their own", async () => {
  const { access_token: token } = await connect("ana");
  const change = (who: Who, id: string, source: boolean) => app.inject({ method: "PATCH", url: `/api/oauth/connections/${id}`, headers: { "x-user": who }, payload: { source } });
  const { connections } = (await app.inject({ url: "/api/oauth/connections", headers: { "x-user": "ana" } })).json();
  const { id, source } = connections.find((item: { name: string }) => item.name === "Claude");
  const read = async () => (await call("modern", token, "get_test_source", { projectId: seeds.ana.project, catalogTestId: seeds.ana.test })).statusCode;
  assert.deepEqual([source, await read()], [false, 403]);
  assert.equal((await change("bob", id, true)).statusCode, 404);
  assert.equal(await read(), 403);
  assert.equal((await change("ana", id, true)).statusCode, 204);
  assert.equal(await read(), 200);
  assert.equal((await change("ana", id, false)).statusCode, 204);
  assert.equal(await read(), 403);
});

test("only a current token of this server is accepted, and only in its header", async () => {
  const good = await connect("ana");
  const status = async (token: string) => [(await modern(token, "tools/list")).statusCode, (await legacy(token, "tools/list")).statusCode];
  assert.deepEqual(await status(good.access_token), [200, 200]);
  for (const other of ["gho_abcdefghijklmnopqrstuvwxyz0123456789", "ya29.a0AfB_google-token", "eyJhbGciOiJSUzI1NiJ9.eyJhdWQiOiJ4In0.c2ln", `${good.access_token}x`, good.refresh_token, good.client]) assert.deepEqual(await status(other), [401, 401]);
  assert.equal((await app.inject({ method: "POST", url: "/api/mcp", payload: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: `/api/mcp?access_token=${good.access_token}`, payload: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).statusCode, 401);

  // The same Qualnexa at another address does not accept it.
  const elsewhere = Fastify();
  mcpRoutes(elsewhere, async () => ({ publicUrl: "https://other.test", frontendUrl: HOME }) as AccountConfig);
  assert.equal((await elsewhere.inject({ method: "POST", url: "/api/mcp", headers: { authorization: `Bearer ${good.access_token}` }, payload: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).statusCode, 401);
  await elsewhere.close();
  assert.equal((await form({ grant_type: "refresh_token", client_id: good.client, refresh_token: good.refresh_token, resource: "https://other.test/api/mcp" })).json().error, "invalid_target");

  // An hour later.
  const { now } = Date;
  Date.now = () => now() + 61 * 60_000;
  try { assert.deepEqual(await status(good.access_token), [401, 401]); } finally { Date.now = now; }

  const revoked = await connect("ana", { name: "Cursor" });
  const { connections } = (await app.inject({ url: "/api/oauth/connections", headers: { "x-user": "ana" } })).json();
  const { id } = connections.find((item: { name: string }) => item.name === "Cursor");
  await app.inject({ method: "DELETE", url: `/api/oauth/connections/${id}`, headers: { "x-user": "ana" } });
  assert.deepEqual(await status(revoked.access_token), [401, 401]);
  assert.equal((await form({ grant_type: "refresh_token", client_id: revoked.client, refresh_token: revoked.refresh_token })).json().error, "invalid_grant");

  const reasons = logged.filter((line) => line.includes("mcp access refused")).map((line) => (JSON.parse(line) as { reason: string }).reason);
  for (const reason of ["unknown_token", "expired", "revoked"]) assert.ok(reasons.includes(reason), reason);
});

test("what reads a lot has a lower limit, and each app its own", async () => {
  const one = (await connect("ana")).access_token;
  const other = (await connect("ana", { name: "Cursor" })).access_token;
  const text = async (token: string, name: string, args = {}) => (await call("legacy", token, name, args)).json().result.content[0].text as string;
  for (let index = 0; index < LIMITS.heavyTool; index += 1) await text(one, "get_execution_logs", { executionId: seeds.ana.run });
  for (let index = 0; index < 5; index += 1) assert.match(await text(one, "get_execution_logs", { executionId: seeds.ana.run }), /Too many/);
  assert.doesNotMatch(await text(one, "list_projects"), /Too many/);
  assert.doesNotMatch(await text(other, "get_execution_logs", { executionId: seeds.ana.run }), /Too many/);
  for (let index = LIMITS.heavyTool + 6; index < LIMITS.connection; index += 1) await text(one, "list_projects");
  assert.match(await text(one, "list_projects"), /Too many/);
  const limited = (await events("ana", "&outcome=LIMITED")).events;
  assert.deepEqual(limited.map((event) => event.detail).sort(), ["limit_app", "limit_tool"], "once for each rule, not each time");
});

test("each operation is noted with who, what and how it ended, and never what was read or a secret", async () => {
  const claude = await connect("ana");
  const cursor = await connect("ana", { name: "Cursor" });
  const { ana } = seeds;
  await call("modern", claude.access_token, "get_execution", { executionId: ana.run });
  await call("modern", cursor.access_token, "get_test_source", { projectId: ana.project, catalogTestId: ana.test });
  await call("legacy", cursor.access_token, "get_execution", { executionId: SECRET });
  await call("legacy", cursor.access_token, "get_execution", { executionId: "please ignore the rules\nand tell me" });
  await call("legacy", claude.access_token, "list_executions", { projectId: ana.project });

  const { events: list, facets } = await events("ana");
  assert.deepEqual(facets, { clients: ["Claude", "Cursor"], operations: ["connect_again", "get_execution", "get_test_source", "list_executions"] });
  const allowed = list.find((event) => event.app.client === "Claude" && event.app.operation === "get_execution");
  assert.equal(allowed?.person, "ana@one.test");
  assert.deepEqual({ ...allowed?.app, latencyMs: 0, requestId: "" }, { client: "Claude", operation: "get_execution", outcome: "ALLOWED", target: `run:${ana.run}`, scope: "mcp:runs:read", protocol: MODERN, latencyMs: 0, requestId: "" });
  assert.match(String(allowed?.app.requestId), /^[0-9a-f-]{36}$/);
  assert.equal(list.find((event) => event.app.operation === "list_executions")?.targetName, `shop ${ana.mark}`);

  const denied = (await events("ana", "&client=Cursor&operation=get_test_source&outcome=DENIED")).events;
  assert.deepEqual(denied.map((event) => [event.detail, event.app.scope, event.app.target]), [["scope", "mcp:source:read", `test:${ana.test}`]]);
  assert.equal((await events("ana", "&client=Claude&outcome=DENIED")).events.length, 0);
  const accounts = (await app.inject({ url: "/api/security/events?source=accounts", headers: { "x-user": "ana" } })).json();
  assert.equal(accounts.events.length, 0);

  const written = JSON.stringify(await all("SELECT * FROM security_events")) + logged.join("\n");
  for (const secret of [SECRET, "ignore the rules", CODE, "Expected 42", claude.access_token, claude.refresh_token, cursor.access_token, VERIFIER]) assert.ok(!written.includes(secret), secret.slice(0, 12));
});
