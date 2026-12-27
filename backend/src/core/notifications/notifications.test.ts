import assert from "node:assert/strict";

import {
  randomBytes,
} from "node:crypto";

import {
  afterEach,
  test,
} from "node:test";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import {
  all,
} from "../../infrastructure/persistence/database.js";

import {
  configureSecretKey,
} from "../settings/secret-box.js";

import {
  resetExecutionMemory,
  saveExecutionJob,
  type StoredExecution,
} from "../execution/execution-store.js";

import type {
  ExecutionJob,
  ExecutionTestResult,
} from "../execution/model.js";

import {
  readAccountConfig,
} from "../accounts/account-config.js";

import {
  devMailboxMessages,
} from "../accounts/mailer.js";

import {
  detectEvents,
  eventsForRule,
} from "./event-detector.js";

import {
  buildMessage,
  slackPayload,
  teamsPayload,
} from "./formatters.js";

import {
  listChannels,
  listDeliveries,
  saveChannel,
  saveRule,
  viewOf,
} from "./notification-store.js";

import {
  NotificationService,
  type TriageSource,
} from "./notification-service.js";

import {
  assertWebhookAllowed,
} from "./webhook-policy.js";

import type {
  NotificationRule,
} from "./model.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  resetExecutionMemory();
  await current?.dispose();
  current = undefined;
});

let sequence = 0;

function t(name: string, status: ExecutionTestResult["status"], message?: string): ExecutionTestResult {
  return { id: `t-${name}-${sequence}`, name, suite: "checkout.spec.ts", status, tags: [], durationMs: 100, ...(message ? { failureMessage: message } : {}) };
}

function job(minutesAgo: number, tests: ExecutionTestResult[], options: { environment?: string; branch?: string; status?: ExecutionJob["status"]; projectId?: string } = {}): ExecutionJob {
  sequence += 1;
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const failed = tests.filter((item) => item.status === "FAILED");
  return {
    id: `e${sequence}`, planId: "ci", projectId: options.projectId ?? "web", projectName: "checkout-web", frameworks: ["Playwright"],
    environment: options.environment ?? "staging", status: options.status ?? (failed.length ? "FAILED" : "PASSED"), lifecycleStatus: "COMPLETED",
    trigger: options.branch ? "CI" : "MANUAL", startedAt: at, finishedAt: at, durationMs: 1000, artifacts: [],
    ...(options.branch ? { ci: { provider: "github" as const, branch: options.branch, commit: "abcdef1234", pipelineUrl: "https://github.com/acme/web/actions/runs/1", files: { results: 1, artifacts: 0 } } } : {}),
    result: {
      total: tests.length, passed: tests.length - failed.length, failed: failed.length, skipped: 0, flaky: tests.filter((item) => item.status === "FLAKY").length, source: "junit", tests,
      failures: failed.map((item) => ({ testId: item.id, testName: item.name, suite: item.suite, category: "ASSERTION" as const, message: item.failureMessage ?? "failed" })),
    },
  };
}

const stored = (item: ExecutionJob): StoredExecution => ({ job: item, createdAt: item.finishedAt as string });

function rule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: "r1", name: "All", enabled: true, events: ["EXECUTION_FAILED", "REGRESSION", "RECOVERED", "NEW_FLAKY", "PASS_RATE_DROP"],
    filters: { projectIds: [], environments: [], branches: [], origins: [] }, passRateThreshold: 0.8, channelIds: ["c1"], includeAi: false,
    createdAt: "", updatedAt: "", ...overrides,
  };
}

test("detects failures, regressions against the same scope, recoveries and new unstable tests", () => {
  const earlier = job(30, [t("pays", "PASSED"), t("refunds", "PASSED")], { branch: "main" });
  const otherScope = job(20, [t("pays", "FAILED")], { branch: "feature/x" });
  const now = job(1, [t("pays", "FAILED", "expected 200 but was 500\n at x"), t("refunds", "PASSED")], { branch: "main" });

  const detected = detectEvents(now, [now, earlier, otherScope].map(stored));
  assert.deepEqual(detected.scope, { environment: "staging", branch: "main" });
  assert.equal(detected.origin, "CI");
  assert.deepEqual(detected.failed?.tests.map((item) => item.name), ["pays"]);
  assert.deepEqual(detected.regression?.tests.map((item) => [item.name, item.message]), [["pays", "expected 200 but was 500"]], "first line of the failure, same scope only");
  assert.deepEqual(detected.newFlaky?.tests.map((item) => item.name), ["pays"]);
  assert.equal(detected.recovered, undefined);

  const fixed = job(0, [t("pays", "PASSED"), t("refunds", "PASSED")], { branch: "main" });
  const after = detectEvents(fixed, [fixed, now, earlier].map(stored));
  assert.equal(after.recovered?.previousExecutionId, now.id);
  assert.equal(after.regression, undefined);
  assert.equal(after.newFlaky, undefined, "already unstable before: not new");
});

test("rules filter by project, environment, branch glob and origin; pass-rate drop fires on crossing only", () => {
  const history = [job(50, [t("a", "PASSED")]), job(40, [t("a", "PASSED")]), job(30, [t("a", "PASSED")]), job(20, [t("a", "PASSED")])];
  const failing = job(1, [t("a", "FAILED")], { branch: "release/2.1" });
  const detected = detectEvents(failing, [failing, ...history].map(stored));

  assert.deepEqual(eventsForRule(rule({ events: ["EXECUTION_FAILED"], filters: { projectIds: [], environments: [], branches: ["release/*"], origins: ["CI"] } }), failing, detected), ["EXECUTION_FAILED"]);
  assert.deepEqual(eventsForRule(rule({ events: ["EXECUTION_FAILED"], filters: { projectIds: [], environments: [], branches: ["main"], origins: [] } }), failing, detected), []);
  assert.deepEqual(eventsForRule(rule({ events: ["EXECUTION_FAILED"], filters: { projectIds: ["other"], environments: [], branches: [], origins: [] } }), failing, detected), []);
  assert.deepEqual(eventsForRule(rule({ events: ["EXECUTION_FAILED"], filters: { projectIds: [], environments: ["qa"], branches: [], origins: [] } }), failing, detected), []);
  assert.deepEqual(eventsForRule(rule({ events: ["EXECUTION_FAILED"], filters: { projectIds: [], environments: [], branches: [], origins: ["LOCAL"] } }), failing, detected), []);

  // 4/4 passed → 4/5 = 80 %: not below 0.85? yes 0.8 < 0.85 → crosses.
  assert.deepEqual(eventsForRule(rule({ events: ["PASS_RATE_DROP"], passRateThreshold: 0.85 }), failing, detected), ["PASS_RATE_DROP"]);
  assert.deepEqual(eventsForRule(rule({ events: ["PASS_RATE_DROP"], passRateThreshold: 0.75 }), failing, detected), [], "still above");

  const again = job(0, [t("a", "FAILED")]);
  const second = detectEvents(again, [again, failing, ...history].map(stored));
  assert.deepEqual(eventsForRule(rule({ events: ["PASS_RATE_DROP"], passRateThreshold: 0.85 }), again, second), [], "already below: no repeat");
  assert.deepEqual(eventsForRule(rule({ enabled: false }), failing, detected), []);
});

test("a run whose report has 0 tests still alerts; one without reports does not, and neither moves the pass rate", () => {
  const history = [job(30, [t("a", "PASSED")]), job(20, [t("a", "PASSED")]), job(10, [t("a", "PASSED")])].map(stored);

  const empty = job(1, [], { status: "NO_RESULTS" });
  const detected = detectEvents(empty, history);
  assert.deepEqual(eventsForRule(rule(), empty, detected), ["EXECUTION_FAILED"]);
  assert.deepEqual([detected.passRate.before, detected.passRate.after], [1, 1]);

  const { result: _result, ...withoutReport } = job(1, [], { status: "NO_RESULTS" });
  assert.deepEqual(eventsForRule(rule(), withoutReport, detectEvents(withoutReport, history)), []);
});

test("webhooks must be https on provider hosts unless any host is allowed", () => {
  assert.equal(assertWebhookAllowed("SLACK", "https://hooks.slack.com/services/T/B/X", false), "https://hooks.slack.com/services/T/B/X");
  assert.ok(assertWebhookAllowed("TEAMS", "https://prod-12.westus.logic.azure.com:443/workflows/abc", false));
  assert.ok(assertWebhookAllowed("TEAMS", "https://acme.webhook.office.com/webhookb2/x", false));
  for (const [type, url] of [["SLACK", "http://hooks.slack.com/x"], ["SLACK", "https://10.0.0.5/hook"], ["TEAMS", "https://hooks.slack.com/x"], ["SLACK", "https://user:pw@hooks.slack.com/x"], ["SLACK", "not a url"]] as const) {
    assert.throws(() => assertWebhookAllowed(type, url, false), /webhook|https|credentials|Slack|Teams/i, url);
  }
  assert.ok(assertWebhookAllowed("SLACK", "https://chat.internal.example/hooks/x", true));
  assert.throws(() => assertWebhookAllowed("SLACK", "http://127.0.0.1:9/x", true), /https/);
});

test("Slack and Teams payloads carry context, tests and links; secrets redacted", () => {
  const failing = job(1, [t("pays <b>", "FAILED", "token=sk-ant-api03-abcdefghijklmnopqrstuvwx leaked")], { branch: "main" });
  const detected = detectEvents(failing, [stored(failing)]);
  const message = buildMessage("EXECUTION_FAILED", failing, detected, "http://app.test");
  const slack = JSON.stringify(slackPayload(message));
  assert.match(slack, /Execution failed · checkout-web/);
  assert.match(slack, /pays &lt;b&gt;/, "escaped for Slack");
  assert.match(slack, /http:\/\/app.test\/#\/reports\/e/);
  assert.match(slack, /actions\/runs\/1/);
  assert.match(slack, /abcdef1/);
  assert.doesNotMatch(slack, /abcdefghijklmnopqrstuvwx/, "secret redacted");
  const teams = teamsPayload(message) as { attachments: Array<{ contentType: string; content: { type: string; body: unknown[]; actions: unknown[] } }> };
  assert.equal(teams.attachments[0]?.contentType, "application/vnd.microsoft.card.adaptive");
  assert.equal(teams.attachments[0]?.content.type, "AdaptiveCard");
  assert.equal(teams.attachments[0]?.content.actions.length, 2);
});

/** Answers each URL with its own sequence of statuses (then 200). */
function fakeWebhooks(statuses: Record<string, number[]>) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "null")) });
    const status = statuses[String(input)]?.shift() ?? 200;
    return new Response(status === 200 ? "ok" : "boom", { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

async function setup() {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));
}

test("channels keep the webhook encrypted and never expose it", async () => {
  await setup();
  const secretUrl = "https://hooks.slack.com/services/T000/B000/XXXXsecretWXYZ";
  const channel = await saveChannel(INITIAL_WORKSPACE, { type: "SLACK", name: "QA", enabled: true, url: secretUrl }, "admin");
  assert.equal(channel.hint, "hooks.slack.com/…WXYZ");
  assert.ok(!JSON.stringify(await all("SELECT * FROM notification_channels")).includes("XXXXsecret"));
  assert.ok(!JSON.stringify((await listChannels(INITIAL_WORKSPACE)).map(viewOf)).includes("XXXXsecret"));
  assert.equal((await listChannels(INITIAL_WORKSPACE))[0]?.url, secretUrl, "readable by the backend to send");
  const renamed = await saveChannel(INITIAL_WORKSPACE, { id: channel.id, type: "SLACK", name: "QA alerts", enabled: false }, "admin");
  assert.equal(renamed.url, secretUrl, "editing without a URL keeps it");
  assert.equal(renamed.enabled, false);
});

test("an alert is sent once per 6 hours, retried on 5xx and recorded as failed on 4xx", async () => {
  await setup();
  const slack = await saveChannel(INITIAL_WORKSPACE, { type: "SLACK", name: "QA", enabled: true, url: "https://hooks.slack.com/services/A" }, "admin");
  const teams = await saveChannel(INITIAL_WORKSPACE, { type: "TEAMS", name: "Team", enabled: true, url: "https://x.webhook.office.com/hook" }, "admin");
  await saveRule(INITIAL_WORKSPACE, { ...rule({ channelIds: [slack.id, teams.id], events: ["EXECUTION_FAILED"] }), id: undefined }, "admin");

  const { calls, fetchImpl } = fakeWebhooks({ "https://hooks.slack.com/services/A": [500, 200], "https://x.webhook.office.com/hook": [404] });
  const service = new NotificationService({ fetchImpl, retryDelaysMs: [1, 1, 1], sleep: async () => undefined, config: () => readAccountConfig({ FRONTEND_URL: "http://app.test" }) });

  const first = job(5, [t("pays", "FAILED", "boom")]);
  await saveExecutionJob(first);
  const records = await service.handleExecutionFinished(first);
  const byChannel = Object.fromEntries(records.map((item) => [item.channelId, item]));
  assert.equal(byChannel[slack.id]?.status, "SENT");
  assert.equal(byChannel[slack.id]?.attempts, 2, "retried after 500");
  assert.equal(byChannel[teams.id]?.status, "FAILED");
  assert.match(byChannel[teams.id]?.error ?? "", /Teams answered 404/);
  assert.ok(!(byChannel[teams.id]?.error ?? "").includes("webhook.office.com"), "no URL in errors");
  assert.equal(calls.length, 3);

  const second = job(1, [t("pays", "FAILED", "boom")]);
  await saveExecutionJob(second);
  const again = await service.handleExecutionFinished(second);
  assert.equal(again.find((item) => item.channelId === slack.id)?.status, "SUPPRESSED");
  assert.equal((await listDeliveries(INITIAL_WORKSPACE, { status: "SUPPRESSED" })).length, 1);
});

test("email channels use the mailer; cancelled runs never notify; AI follow-up after triage", async () => {
  await setup();
  const email = await saveChannel(INITIAL_WORKSPACE, { type: "EMAIL", name: "Leads", enabled: true, recipients: ["lead@example.com"] }, "admin");
  await saveRule(INITIAL_WORKSPACE, { ...rule({ channelIds: [email.id], events: ["EXECUTION_FAILED"], includeAi: true }), id: undefined }, "admin");

  const triage: TriageSource = {
    status: async () => ({ ready: true }),
    startExecutionTriage: async () => ({ id: "a1", status: "RUNNING" }),
    getAnalysis: async () => ({ status: "COMPLETED", result: { summary: "The cart API returns 500.", findings: [{ test: "pays", verdict: "PRODUCT_BUG", confidence: 0.9, rootCause: "API regression", suggestedFix: "Fix the endpoint" }] } }),
  };
  const service = new NotificationService({ ai: triage, aiPollMs: 1, sleep: async () => undefined, config: () => readAccountConfig({ FRONTEND_URL: "http://app.test" }) });

  const cancelled = job(3, [t("pays", "FAILED")], { status: "CANCELLED" });
  assert.deepEqual(await service.handleExecutionFinished(cancelled), []);

  const failing = job(1, [t("pays", "FAILED", "boom")]);
  await saveExecutionJob(failing);
  const records = await service.handleExecutionFinished(failing);
  assert.equal(records[0]?.status, "SENT");
  await new Promise((resolve) => setTimeout(resolve, 20));

  const mails = devMailboxMessages().filter((mail) => mail.to === "lead@example.com");
  assert.ok(mails.some((mail) => mail.subject === "[Qualnexa] Execution failed · checkout-web"));
  assert.ok(mails.some((mail) => mail.subject === "[Qualnexa] AI analysis · checkout-web" && mail.text.includes("Product bug")));
  assert.equal((await listDeliveries(INITIAL_WORKSPACE)).filter((item) => item.kind === "AI_FOLLOW_UP" && item.status === "SENT").length, 1);
});

test("the AI follow-up is skipped (and recorded) without a ready provider", async () => {
  await setup();
  const slack = await saveChannel(INITIAL_WORKSPACE, { type: "SLACK", name: "QA", enabled: true, url: "https://hooks.slack.com/services/A" }, "admin");
  await saveRule(INITIAL_WORKSPACE, { ...rule({ channelIds: [slack.id], events: ["EXECUTION_FAILED"], includeAi: true }), id: undefined }, "admin");
  const { fetchImpl } = fakeWebhooks({});
  const service = new NotificationService({ fetchImpl, ai: { status: async () => ({ ready: false }), startExecutionTriage: async () => { throw new Error("no"); }, getAnalysis: async () => ({ status: "FAILED" }) } });
  const failing = job(1, [t("pays", "FAILED")]);
  await saveExecutionJob(failing);
  await service.handleExecutionFinished(failing);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const skipped = await listDeliveries(INITIAL_WORKSPACE, { status: "SKIPPED" });
  assert.equal(skipped.length, 1);
  assert.match(skipped[0]?.error ?? "", /No AI provider/);
});
