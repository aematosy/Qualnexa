import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";

import { createInspectionService } from "../composition.js";
import { AccountService } from "../core/accounts/account-service.js";
import { createAccount, issueToken, type Account } from "../core/accounts/account-store.js";
import { saveAnalysis, saveConversation } from "../core/ai/ai-store.js";
import { AiService } from "../core/ai/ai-service.js";
import { ExecutionService } from "../core/execution/execution-service.js";
import { saveExecutionJob, saveExecutionPlan } from "../core/execution/execution-store.js";
import type { ExecutionJob, ExecutionPlan } from "../core/execution/model.js";
import { GitHubRunService } from "../core/github/github-run-service.js";
import { createIngestToken } from "../core/ingestion/ingest-tokens.js";
import { IngestionService } from "../core/ingestion/ingestion-service.js";
import { NotificationService } from "../core/notifications/notification-service.js";
import { recordDelivery, saveChannel, saveRule } from "../core/notifications/notification-store.js";
import { registerCiProject } from "../core/project/ci-project.js";
import { registerRunner } from "../core/runners/runner-store.js";
import { RunnerService } from "../core/runners/runner-service.js";
import { effectiveEnv, updateSettings } from "../core/settings/settings-store.js";
import { INITIAL_WORKSPACE, newWorkspace } from "../core/workspaces/workspace.js";
import { all } from "../infrastructure/persistence/database.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { aiRoutes } from "./ai-routes.js";
import { analyticsRoutes } from "./analytics-routes.js";
import { authRoutes } from "./auth-routes.js";
import { executionPreferencesRoutes } from "./execution-preferences-routes.js";
import { executionRoutes } from "./execution-routes.js";
import { gitHubRoutes } from "./github-routes.js";
import { HOSTED_ROUTES } from "./hosted-guard.js";
import { ingestRoutes } from "./ingest-routes.js";
import { mcpRoutes } from "./mcp-routes.js";
import { notificationRoutes } from "./notification-routes.js";
import { oauthRoutes } from "./oauth-routes.js";
import { projectRoutes } from "./project-routes.js";
import { reportRoutes } from "./report-routes.js";
import { runnerRoutes } from "./runner-routes.js";
import { settingsConfigRoutes } from "./settings-config-routes.js";
import { settingsRoutes } from "./settings-routes.js";
import { teamRoutes } from "./team-routes.js";
import { securityRoutes } from "./security-routes.js";
import { testSourceRoutes } from "./test-source-routes.js";
import { usageRoutes } from "./usage-routes.js";

/** In everything that is Ana's: if it appears in an answer to Bob, it leaked. */
const MARK = "ANA-ONLY";
const SECRET = "sk-ana-only-0123456789";

/** What to ask, with the ids of Ana, and what Bob must get. */
interface Check { url?: string; body?: object; expect: number | number[] }
interface Seed { project: string; run: string; plan: string; token: string; runner: string; channel: string; rule: string; invitation: string; user: string }

const NOT_FOUND = 404;
const checks = (id: Seed): Record<string, Check> => ({
  "GET /api/team": { expect: 200 },
  "POST /api/team/invitations": { body: { email: "x@else.org" }, expect: 201 },
  "POST /api/team/invitations/:id/resend": { url: `/api/team/invitations/${id.invitation}/resend`, expect: NOT_FOUND },
  "DELETE /api/team/invitations/:id": { url: `/api/team/invitations/${id.invitation}`, expect: NOT_FOUND },
  "PATCH /api/team/users/:id": { url: `/api/team/users/${id.user}`, body: { status: "DISABLED" }, expect: NOT_FOUND },

  "GET /api/projects": { expect: 200 },
  "POST /api/projects/ci": { body: { name: "shop" }, expect: 201 },
  "GET /api/projects/:id/ingest-tokens": { url: `/api/projects/${id.project}/ingest-tokens`, expect: NOT_FOUND },
  "POST /api/projects/:id/ingest-tokens": { url: `/api/projects/${id.project}/ingest-tokens`, body: { name: "mine" }, expect: NOT_FOUND },
  "DELETE /api/ingest-tokens/:id": { url: `/api/ingest-tokens/${id.token}`, expect: NOT_FOUND },
  "GET /api/projects/:id/tests/source": { url: `/api/projects/${id.project}/tests/source?testId=t`, expect: NOT_FOUND },
  "GET /api/integrations": { expect: 200 },
  "GET /api/ingest/recent": { url: `/api/ingest/recent?projectId=${id.project}`, expect: 200 },

  "GET /api/github/repositories": { expect: 409 },
  "GET /api/github/workflows": { url: "/api/github/workflows?repository=a/b&branch=main", expect: 409 },
  "PUT /api/projects/:id/github": { url: `/api/projects/${id.project}/github`, body: { repository: "a/b", workflow: "ci.yml", branch: "main" }, expect: NOT_FOUND },
  "DELETE /api/projects/:id/github": { url: `/api/projects/${id.project}/github`, expect: NOT_FOUND },
  "GET /api/projects/:id/github/inputs": { url: `/api/projects/${id.project}/github/inputs`, expect: NOT_FOUND },

  "GET /api/runners": { url: "/api/runners?revoked=true", expect: 200 },
  "POST /api/runners/codes": { expect: 201 },
  "PATCH /api/runners/:id": { url: `/api/runners/${id.runner}`, body: { membersCanRun: true }, expect: NOT_FOUND },
  "DELETE /api/runners/:id": { url: `/api/runners/${id.runner}`, expect: NOT_FOUND },
  "POST /api/runners/:id/projects": { url: `/api/runners/${id.runner}/projects`, body: { foundId: "f" }, expect: NOT_FOUND },
  "POST /api/runners/:id/folder": { url: `/api/runners/${id.runner}/folder`, expect: NOT_FOUND },
  "GET /api/runners/:id/tools": { url: `/api/runners/${id.runner}/tools`, expect: NOT_FOUND },
  "DELETE /api/runners/:id/projects/:projectId": { url: `/api/runners/${id.runner}/projects/${id.project}`, expect: NOT_FOUND },

  "GET /api/executions": { url: `/api/executions?projectId=${id.project}`, expect: 200 },
  "GET /api/executions/facets": { url: `/api/executions/facets?projectId=${id.project}`, expect: 200 },
  "GET /api/executions/jobs": { expect: 200 },
  "GET /api/executions/jobs/:id": { url: `/api/executions/jobs/${id.run}`, expect: NOT_FOUND },
  "GET /api/executions/jobs/:id/logs": { url: `/api/executions/jobs/${id.run}/logs`, expect: NOT_FOUND },
  "GET /api/executions/jobs/:id/plan": { url: `/api/executions/jobs/${id.run}/plan`, expect: NOT_FOUND },
  "POST /api/executions/plan": { body: { projectId: id.project, selection: { type: "ALL" }, environment: "qa" }, expect: NOT_FOUND },
  "POST /api/executions/jobs": { body: { planId: id.plan }, expect: NOT_FOUND },
  "POST /api/executions/jobs/:id/cancel": { url: `/api/executions/jobs/${id.run}/cancel`, expect: NOT_FOUND },
  "GET /api/executions/jobs/:id/artifacts/:index/download": { url: `/api/executions/jobs/${id.run}/artifacts/0/download`, expect: NOT_FOUND },
  "GET /api/executions/jobs/:id/artifacts/:index/view": { url: `/api/executions/jobs/${id.run}/artifacts/0/view`, expect: NOT_FOUND },

  "GET /api/analytics/dashboard": { url: "/api/analytics/dashboard?days=30", expect: 200 },
  "GET /api/analytics/reports": { url: `/api/analytics/reports?days=30&projectId=${id.project}`, expect: [200, NOT_FOUND] },
  "GET /api/analytics/comparison": { url: "/api/analytics/comparison?dimension=environment&days=30", expect: 200 },
  "GET /api/analytics/test-history": { url: `/api/analytics/test-history?projectId=${id.project}&testKey=${encodeURIComponent("n:s:t")}`, expect: [200, NOT_FOUND] },

  "GET /api/ai/status": { expect: 200 },
  "GET /api/ai/choices": { expect: 200 },
  "GET /api/ai/analyst": { expect: 200 },
  "GET /api/ai/analyses/latest": { url: `/api/ai/analyses/latest?kind=execution&subjects=${id.run}`, expect: 200 },
  "GET /api/ai/analyses/:id": { url: "/api/ai/analyses/ana-analysis", expect: NOT_FOUND },
  "POST /api/ai/analyses": { body: { kind: "execution", executionId: id.run }, expect: [NOT_FOUND, 503] },
  "GET /api/ai/conversations": { expect: 200 },
  "POST /api/ai/conversations": { body: { message: "What failed?", executionId: id.run }, expect: [NOT_FOUND, 503] },
  "GET /api/ai/conversations/:id": { url: "/api/ai/conversations/ana-chat", expect: NOT_FOUND },
  "POST /api/ai/conversations/:id/messages": { url: "/api/ai/conversations/ana-chat/messages", body: { message: "And?" }, expect: [NOT_FOUND, 503] },
  "POST /api/ai/conversations/:id/stop": { url: "/api/ai/conversations/ana-chat/stop", expect: NOT_FOUND },
  "GET /api/ai/conversations/:id/live": { url: "/api/ai/conversations/ana-chat/live", expect: NOT_FOUND },
  "DELETE /api/ai/conversations/:id": { url: "/api/ai/conversations/ana-chat", expect: NOT_FOUND },

  "GET /api/notifications/channels": { expect: 200 },
  "POST /api/notifications/channels": { body: { type: "EMAIL", name: "Strangers", recipients: ["stranger@else.org"] }, expect: 400 },
  "PATCH /api/notifications/channels/:id": { url: `/api/notifications/channels/${id.channel}`, body: { name: "x" }, expect: NOT_FOUND },
  "DELETE /api/notifications/channels/:id": { url: `/api/notifications/channels/${id.channel}`, expect: NOT_FOUND },
  "POST /api/notifications/channels/:id/test": { url: `/api/notifications/channels/${id.channel}/test`, expect: NOT_FOUND },
  "GET /api/notifications/rules": { expect: 200 },
  "POST /api/notifications/rules": { body: { name: "r", events: ["EXECUTION_FAILED"], channelIds: [id.channel] }, expect: 400 },
  "PATCH /api/notifications/rules/:id": { url: `/api/notifications/rules/${id.rule}`, body: { name: "x" }, expect: NOT_FOUND },
  "DELETE /api/notifications/rules/:id": { url: `/api/notifications/rules/${id.rule}`, expect: NOT_FOUND },
  "GET /api/notifications/deliveries": { expect: 200 },

  "GET /api/usage": { expect: 200 },
  "GET /api/security/events": { expect: 200 },

  "GET /api/settings/summary": { expect: 200 },
  "GET /api/settings/config": { expect: 200 },
  "PUT /api/settings/config": { body: { changes: { QUALNEXA_OPEN_SIGNUP: true } }, expect: 403 },
  "GET /api/settings/ai/providers": { expect: 200 },
  "GET /api/settings/ai/models": { url: "/api/settings/ai/models?provider=openai", expect: [200, 400, 502, 503] },
  "PUT /api/settings/ai/models": { body: { provider: "openai", model: "m" }, expect: [200, 400] },
  "POST /api/settings/test/ai": { expect: [200, 400, 502, 503] },
  "POST /api/settings/test/email": { expect: 403 },
});

/** The ones that are of no space, and why. A route that is in no list fails the test: decide first whose data it gives. */
const OF_NO_SPACE: Record<string, RegExp> = {
  "one's own account, or none": /\/api\/(auth|platform)\//,
  "the connections of one's own account": /\/api\/oauth\//,
  "the account of its connection, below": /\/api\/mcp$/,
  "a computer or a project with its own key": /\/api\/(runner\/v1|ingest\/v1)\//,
  "a request that only who began it knows": /\/api\/runners\/pairings\//,
  "a signed pass for one report": /\/api\/reports\//,
  "the same script for everyone": /qualnexa-publish\.sh$/,
};

let app: FastifyInstance;
let database: Awaited<ReturnType<typeof useTempDatabase>>;
let ana: Account;
let bob: Account;
let who: Account;
let seed: Seed;
const registered = new Set<string>();
const env = { ...process.env };

before(async () => {
  process.env.QUALNEXA_HOSTED = "true";
  process.env.OPENAI_API_KEY = SECRET;
  database = await useTempDatabase();
  ana = await createAccount({ email: "ana@one.test", name: `Ana ${MARK}`, workspace: INITIAL_WORKSPACE, role: "ADMIN", owner: true, verified: true });
  bob = await createAccount({ email: "bob@two.test", name: "Bob", workspace: newWorkspace(), role: "ADMIN", verified: true });

  const project = await registerCiProject(INITIAL_WORKSPACE, `shop ${MARK}`);
  const at = new Date().toISOString();
  const plan = { id: "ana-plan", projectId: project.id, projectName: MARK, status: "READY", frameworks: [], selection: { type: "ALL" } } as unknown as ExecutionPlan;
  saveExecutionPlan(plan);
  const job: ExecutionJob = {
    id: "ana-run", planId: plan.id, projectId: project.id, projectName: MARK, frameworks: [], status: "FAILED", lifecycleStatus: "COMPLETED", trigger: "CI", environment: MARK, ci: { provider: "github", branch: MARK }, finishedAt: at,
    result: { total: 1, passed: 0, failed: 1, skipped: 0, flaky: 0, source: "JUnit", tests: [{ id: "t", name: MARK, suite: "s", status: "FAILED", failureMessage: MARK, tags: [] }] },
    artifacts: [{ type: "LOG", name: MARK, relativePath: "a.log", absolutePath: "/nowhere", sizeBytes: 1, contentType: "text/plain" }],
  } as unknown as ExecutionJob;
  await saveExecutionJob(job);
  await saveExecutionJob({ ...job, id: "ana-running", status: "RUNNING", lifecycleStatus: "RUNNING", finishedAt: undefined, result: undefined } as unknown as ExecutionJob);
  const { info } = await createIngestToken(project.id, MARK);
  const { runner } = await registerRunner(INITIAL_WORKSPACE, { name: MARK, platform: "darwin", createdBy: ana.email });
  const channel = await saveChannel(INITIAL_WORKSPACE, { type: "SLACK", name: MARK, enabled: true, url: "https://hooks.slack.com/services/A" }, "ana");
  const rule = await saveRule(INITIAL_WORKSPACE, { name: MARK, enabled: true, events: ["EXECUTION_FAILED"], filters: { projectIds: [], environments: [], branches: [], origins: [] }, passRateThreshold: null, channelIds: [channel.id], includeAi: false, id: undefined } as Parameters<typeof saveRule>[1], "ana");
  await recordDelivery(INITIAL_WORKSPACE, { event: "EXECUTION_FAILED", kind: "ALERT", ruleId: rule.id, channelId: channel.id, projectId: project.id, executionId: job.id, status: "SENT", attempts: 1, dedupKey: "k", summary: MARK } as Parameters<typeof recordDelivery>[1]);
  await saveAnalysis(INITIAL_WORKSPACE, { id: "ana-analysis", kind: "execution", subject: job.id, status: "COMPLETED", createdAt: at, provider: "p", model: MARK } as Parameters<typeof saveAnalysis>[1]);
  // Of an earlier version: without owner, it is of everyone in the space.
  await saveConversation(INITIAL_WORKSPACE, { id: "ana-chat", title: MARK, status: "IDLE", createdAt: at, updatedAt: at, turns: [], messages: [] } as unknown as Parameters<typeof saveConversation>[1]);
  const { record } = await issueToken({ kind: "INVITE", email: "ana-only@one.test", role: "MEMBER", invitedBy: ana.id, workspace: INITIAL_WORKSPACE, shares: true, ttlMs: 60_000 });
  await updateSettings({ workspace: INITIAL_WORKSPACE, owner: true }, { QUALNEXA_AI_TEAM_RULES: MARK, QUALNEXA_ALLOWED_DOMAINS: "ana-only.test" }, "ana");
  seed = { project: project.id, run: job.id, plan: plan.id, token: info.id, runner: runner.id, channel: channel.id, rule: rule.id, invitation: record.id, user: ana.id };

  app = Fastify();
  app.addHook("onRoute", ({ method, url }) => { for (const one of [method].flat()) if (one !== "HEAD" && url.startsWith("/api/")) registered.add(`${one} ${url}`); });
  app.addHook("onRequest", async (request) => { request.account = who; });
  await app.register(multipart);
  await app.register((await import("@fastify/cookie")).default);
  const accounts = new AccountService();
  const ai = new AiService();
  const runners = new RunnerService();
  const github = new GitHubRunService();
  const executions = new ExecutionService([], [], { execute: () => Promise.reject(new Error("not used")) });
  await authRoutes(app, accounts);
  await oauthRoutes(app, accounts);
  await teamRoutes(app, accounts);
  await usageRoutes(app);
  await securityRoutes(app);
  await projectRoutes(app, createInspectionService());
  await executionRoutes(app, executions, runners, github);
  await runnerRoutes(app, runners);
  await gitHubRoutes(app, github);
  await reportRoutes(app);
  await executionPreferencesRoutes(app);
  await settingsRoutes(app);
  await analyticsRoutes(app);
  await testSourceRoutes(app, createInspectionService(), runners);
  await aiRoutes(app, ai);
  mcpRoutes(app, () => accounts.config());
  await settingsConfigRoutes(app, accounts, ai);
  await notificationRoutes(app, new NotificationService({ ai }));
  await ingestRoutes(app, new IngestionService([], ai));
  app.get("/api/platform/status", async () => ({}));
  await app.ready();
});

after(async () => {
  await app.close();
  await database.dispose();
  process.env = env;
});

const ask = (route: string, { url, body }: Check) => {
  const [method, path] = route.split(" ") as ["GET", string];
  return app.inject({ method, url: url ?? path, ...(body ? { payload: body } : {}) });
};

/** Every row that is Ana's, as it is stored. */
const hers = async () => {
  const rows: unknown[] = [];
  for (const table of ["projects", "executions", "runners", "ai_analyses", "ai_conversations", "settings", "notification_channels", "notification_rules", "notification_deliveries", "users", "auth_tokens"]) {
    rows.push(await all(`SELECT * FROM ${table} WHERE workspace_id = 'initial' ORDER BY 1, 2`));
  }
  rows.push(await all("SELECT * FROM ingest_tokens ORDER BY id"));
  return rows;
};

test("every route of the application says whose data it gives", () => {
  const known = checks(seed);
  const missing = [...registered].filter((route) => HOSTED_ROUTES.has(route) && !known[route] && !Object.values(OF_NO_SPACE).some((path) => path.test(route)));
  assert.deepEqual(missing, [], "add them to the checks of this test");
  assert.deepEqual([...HOSTED_ROUTES].filter((route) => !registered.has(route)), [], "routes that this test does not register");
  assert.deepEqual(Object.keys(known).filter((route) => !registered.has(route)), []);
});

test("an account sees and changes nothing of another space, with any route", async () => {
  who = bob;
  const earlier = await hers();

  for (const [route, check] of Object.entries(checks(seed))) {
    const answer = await ask(route, check);
    assert.ok([check.expect].flat().includes(answer.statusCode), `${route}: ${answer.statusCode} ${answer.body.slice(0, 300)}`);
    assert.doesNotMatch(answer.body, new RegExp(`${MARK}|ana-only|ana@one|${SECRET.slice(-4)}|${ana.id}`, "i"), route);
  }

  assert.deepEqual(await hers(), earlier, "nothing of hers changed");
});

test("the owner has her data, and does not see the ones of the others either", async () => {
  who = bob;
  const project = (await app.inject({ method: "POST", url: "/api/projects/ci", payload: { name: "BOB-ONLY" } })).json() as { id: string };
  who = ana;
  const projects = await app.inject({ url: "/api/projects" });
  assert.match(projects.body, new RegExp(MARK));
  assert.doesNotMatch(projects.body, /BOB-ONLY/);
  assert.equal((await app.inject({ url: `/api/projects/${project.id}/ingest-tokens` })).statusCode, 404);
  assert.doesNotMatch((await app.inject({ url: "/api/team" })).body, /bob@two/);
  assert.equal((await app.inject({ url: "/api/executions/jobs/ana-run" })).statusCode, 200);
  assert.equal(((await app.inject({ url: "/api/settings/config" })).json() as { oauth?: unknown }).oauth !== undefined, true);
});

test("the keys of the server and of a space are only used by it", async () => {
  assert.equal((await effectiveEnv(INITIAL_WORKSPACE)).OPENAI_API_KEY, SECRET);
  assert.equal((await effectiveEnv(bob.workspace)).OPENAI_API_KEY, undefined);
  await updateSettings({ workspace: bob.workspace, owner: false }, { OPENAI_API_KEY: "sk-bob-0123456789" }, "bob");
  assert.equal((await effectiveEnv(bob.workspace)).OPENAI_API_KEY, "sk-bob-0123456789");
  assert.equal((await effectiveEnv(INITIAL_WORKSPACE)).OPENAI_API_KEY, SECRET);
});

test("two spaces can have a project with the same name", async () => {
  const [mine, theirs, again] = [await registerCiProject(ana.workspace, "same"), await registerCiProject(bob.workspace, "same"), await registerCiProject(bob.workspace, "same")];
  assert.notEqual(mine.id, theirs.id);
  assert.equal(again.id, theirs.id);
});
