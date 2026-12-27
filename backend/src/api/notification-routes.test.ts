import assert from "node:assert/strict";

import {
  randomBytes,
} from "node:crypto";

import {
  afterEach,
  test,
} from "node:test";

import Fastify from "fastify";

import {
  useTempDatabase,
} from "../test-support/temp-database.js";

import {
  configureSecretKey,
} from "../core/settings/secret-box.js";

import {
  NotificationService,
} from "../core/notifications/notification-service.js";

import {
  notificationRoutes,
} from "./notification-routes.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

const SECRET_URL = "https://hooks.slack.com/services/T0/B0/topSecretPart1234";

async function setup() {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));
  const sent: unknown[] = [];
  const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response("ok"); }) as typeof fetch;
  const app = Fastify();
  app.addHook("onRequest", async (request) => {
    request.account = { workspace: INITIAL_WORKSPACE, owner: true,
      id: "u1", email: "ada@example.com", name: "Ada", role: request.headers["x-test-role"] === "MEMBER" ? "MEMBER" : "ADMIN",
      status: "ACTIVE", verified: true, hasPassword: true, providers: [], createdAt: "2026-12-07T00:00:00.000Z",
    };
  });
  await notificationRoutes(app, new NotificationService({ fetchImpl, retryDelaysMs: [], sleep: async () => undefined }));
  return { app, sent };
}

test("admins manage channels and rules; webhook URLs never come back", async () => {
  const { app, sent } = await setup();

  const bad = await app.inject({ method: "POST", url: "/api/notifications/channels", payload: { type: "SLACK", name: "x", url: "http://10.0.0.5/hook" } });
  assert.equal(bad.statusCode, 400);

  const created = await app.inject({ method: "POST", url: "/api/notifications/channels", payload: { type: "SLACK", name: "QA alerts", url: SECRET_URL } });
  assert.equal(created.statusCode, 201, created.body);
  assert.ok(!created.body.includes("topSecretPart"));
  assert.equal(created.json().hint, "hooks.slack.com/…1234");
  const channelId = created.json().id as string;

  const list = await app.inject({ method: "GET", url: "/api/notifications/channels" });
  assert.ok(!list.body.includes("topSecretPart"));

  const tested = await app.inject({ method: "POST", url: `/api/notifications/channels/${channelId}/test` });
  assert.equal(tested.statusCode, 200, tested.body);
  assert.equal(tested.json().status, "SENT");
  assert.match(JSON.stringify(sent[0]), /Qualnexa test notification/);

  const noThreshold = await app.inject({ method: "POST", url: "/api/notifications/rules", payload: { name: "Drops", events: ["PASS_RATE_DROP"], channelIds: [channelId] } });
  assert.equal(noThreshold.statusCode, 400);
  const noChannel = await app.inject({ method: "POST", url: "/api/notifications/rules", payload: { name: "x", events: ["REGRESSION"], channelIds: [] } });
  assert.equal(noChannel.statusCode, 400);

  const ruleResponse = await app.inject({ method: "POST", url: "/api/notifications/rules", payload: { name: "Release regressions", events: ["REGRESSION", "PASS_RATE_DROP"], passRateThreshold: 0.8, channelIds: [channelId], filters: { branches: ["release/*"] }, includeAi: true } });
  assert.equal(ruleResponse.statusCode, 201, ruleResponse.body);
  assert.deepEqual(ruleResponse.json().filters, { projectIds: [], environments: [], branches: ["release/*"], origins: [] });

  const toggled = await app.inject({ method: "PATCH", url: `/api/notifications/rules/${ruleResponse.json().id}`, payload: { enabled: false } });
  assert.equal(toggled.json().enabled, false);

  const deliveries = await app.inject({ method: "GET", url: "/api/notifications/deliveries" });
  assert.equal(deliveries.json()[0].kind, "TEST");
  assert.ok(!deliveries.body.includes("topSecretPart"));

  assert.equal((await app.inject({ method: "DELETE", url: `/api/notifications/channels/${channelId}` })).statusCode, 200);
  const after = await app.inject({ method: "GET", url: "/api/notifications/rules" });
  assert.deepEqual(after.json()[0].channelIds, [], "rules drop deleted channels");
  await app.close();
});

test("members cannot use the notification API", async () => {
  const { app } = await setup();
  for (const [method, url] of [["GET", "/api/notifications/channels"], ["POST", "/api/notifications/channels"], ["GET", "/api/notifications/rules"], ["GET", "/api/notifications/deliveries"]] as const) {
    const response = await app.inject({ method, url, headers: { "x-test-role": "MEMBER" }, ...(method === "POST" ? { payload: { type: "EMAIL", name: "x", recipients: ["a@b.co"] } } : {}) });
    assert.equal(response.statusCode, 403, `${method} ${url}`);
  }
  await app.close();
});
