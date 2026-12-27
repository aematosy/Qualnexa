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
  effectiveEnv,
} from "../core/settings/settings-store.js";

import {
  readAccountConfig,
} from "../core/accounts/account-config.js";

import {
  AccountService,
} from "../core/accounts/account-service.js";

import {
  devMailboxMessages,
} from "../core/accounts/mailer.js";

import {
  readAiConfig,
} from "../core/ai/config.js";

import {
  AiService,
} from "../core/ai/ai-service.js";

import {
  settingsConfigRoutes,
} from "./settings-config-routes.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

async function setup() {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));
  const accounts = new AccountService(async () => readAccountConfig({ FRONTEND_URL: "http://app.test", ...await effectiveEnv(INITIAL_WORKSPACE, {}) }));
  const calls: string[] = [];
  const ai = new AiService(async () => readAiConfig(await effectiveEnv(INITIAL_WORKSPACE, {})), (config) => ({
    id: config.provider,
    model: config.model ?? "none",
    complete: async () => {
      calls.push(`${config.provider}:${config.model}:${config.apiKey ? "key" : "nokey"}`);
      return { content: [{ type: "text", text: "<think>hmm</think>OK" }], stopReason: "end", usage: { inputTokens: 1, outputTokens: 1 }, model: config.model ?? "none" };
    },
  }));

  const app = Fastify();
  app.addHook("onRequest", async (request) => {
    request.account = { workspace: INITIAL_WORKSPACE, owner: true,
      id: "u1", email: "ada@example.com", name: "Ada", role: request.headers["x-test-role"] === "MEMBER" ? "MEMBER" : "ADMIN",
      status: "ACTIVE", verified: true, hasPassword: true, providers: [], createdAt: "2026-12-06T00:00:00.000Z",
    };
  });
  await settingsConfigRoutes(app, accounts, ai);
  return { app, calls };
}

test("administrators configure the AI from Settings and it applies without a restart", async () => {
  const { app, calls } = await setup();
  const secret = "sk-live-0123456789abcdefZZ99";

  const saved = await app.inject({ method: "PUT", url: "/api/settings/config", payload: { changes: { QUALNEXA_AI_PROVIDER: "openai", QUALNEXA_AI_MODEL: "gpt-test", OPENAI_API_KEY: secret } } });
  assert.equal(saved.statusCode, 200, saved.body);
  assert.ok(!saved.body.includes(secret), "the secret never comes back");
  assert.equal(saved.json().ai.provider, "openai");
  assert.equal(saved.json().ai.ready, true);

  const read = await app.inject({ method: "GET", url: "/api/settings/config" });
  assert.ok(!read.body.includes(secret));
  assert.equal(read.json().settings.find((item: { key: string }) => item.key === "OPENAI_API_KEY").hint, "…ZZ99");
  assert.equal(read.json().oauth.google, "http://app.test/api/auth/oauth/google/callback");

  const tested = await app.inject({ method: "POST", url: "/api/settings/test/ai" });
  assert.equal(tested.statusCode, 200, tested.body);
  assert.equal(tested.json().reply, "OK", "reasoning blocks removed");
  assert.deepEqual(calls, ["openai:gpt-test:key"]);

  const invalid = await app.inject({ method: "PUT", url: "/api/settings/config", payload: { changes: { QUALNEXA_SESSION_DAYS: 500 } } });
  assert.equal(invalid.statusCode, 400);
  await app.close();
});

test("members cannot read or change the configuration; the test email goes to whoever tests", async () => {
  const { app } = await setup();
  assert.equal((await app.inject({ method: "GET", url: "/api/settings/config", headers: { "x-test-role": "MEMBER" } })).statusCode, 403);
  assert.equal((await app.inject({ method: "PUT", url: "/api/settings/config", headers: { "x-test-role": "MEMBER" }, payload: { changes: { QUALNEXA_OPEN_SIGNUP: true } } })).statusCode, 403);

  const email = await app.inject({ method: "POST", url: "/api/settings/test/email" });
  assert.equal(email.json().delivery, "dev");
  assert.equal(devMailboxMessages()[0]?.to, "ada@example.com");
  await app.close();
});
