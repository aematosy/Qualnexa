import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import Fastify from "fastify";

import {
  ExecutionService,
} from "../core/execution/execution-service.js";

import {
  resetExecutionMemory,
  saveExecutionJob,
} from "../core/execution/execution-store.js";

import {
  resetLogMemory,
} from "../core/execution/execution-log-store.js";

import {
  maxConcurrentExecutions,
} from "../core/execution/execution-limits.js";

import {
  useTempDatabase,
} from "../test-support/temp-database.js";

import {
  attachmentDisposition,
  executionRoutes,
} from "./execution-routes.js";

import {
  settingsRoutes,
} from "./settings-routes.js";
import { signedIn } from "../test-support/signed-in.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
const saved = { days: process.env.QUALNEXA_SESSION_DAYS, limit: process.env.QUALNEXA_MAX_CONCURRENT_EXECUTIONS };

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(async () => {
  resetExecutionMemory();
  resetLogMemory();
  await current?.dispose();
  current = undefined;
  setEnv("QUALNEXA_SESSION_DAYS", saved.days);
  setEnv("QUALNEXA_MAX_CONCURRENT_EXECUTIONS", saved.limit);
});

test("the list of executions is bounded and only has summaries", async () => {
  current = await useTempDatabase();
  for (let index = 0; index < 60; index += 1) {
    await saveExecutionJob({ id: `e${index}`, planId: "p", projectId: "p", projectName: "P", frameworks: [], status: "PASSED", lifecycleStatus: "COMPLETED", trigger: "MANUAL", artifacts: [] });
  }

  const app = Fastify();
  signedIn(app);
  await executionRoutes(app, new ExecutionService([], [], { execute: () => Promise.reject(new Error("not used")) }));
  const get = (query: string) => app.inject({ method: "GET", url: `/api/executions/jobs${query}` });

  const list = (await get("")).json() as Record<string, unknown>[];
  assert.equal(list.length, 50);
  assert.deepEqual([list[0]?.artifactCount, "artifacts" in (list[0] ?? {})], [0, false]);
  assert.equal(((await get("?limit=3")).json() as unknown[]).length, 3);
  assert.equal((await get("?limit=9999")).statusCode, 400);
  await app.close();
});

test("the settings summary reports the values in force", async () => {
  current = await useTempDatabase();
  setEnv("QUALNEXA_SESSION_DAYS", "3");
  setEnv("QUALNEXA_MAX_CONCURRENT_EXECUTIONS", "4");
  const app = Fastify();
  signedIn(app);
  await settingsRoutes(app);

  const summary = (await app.inject({ method: "GET", url: "/api/settings/summary" })).json();
  assert.equal(summary.profile.sessionDurationMinutes, 3 * 24 * 60);
  assert.deepEqual([summary.execution.maximumConcurrentExecutions, summary.execution.defaultTimeoutMinutes, summary.execution.processKillGracePeriodSeconds], [4, 30, 5]);
  await app.close();
});

test("an invalid concurrency limit falls back to the default", () => {
  for (const value of [undefined, "", "0", "-1", "2.5", "many", "1000"]) {
    assert.equal(maxConcurrentExecutions({ QUALNEXA_MAX_CONCURRENT_EXECUTIONS: value }), 2, String(value));
  }
  assert.equal(maxConcurrentExecutions({ QUALNEXA_MAX_CONCURRENT_EXECUTIONS: "8" }), 8);
});

test("downloads keep any file name without breaking the header", () => {
  assert.equal(attachmentDisposition("report.zip"), "attachment; filename=\"report.zip\"; filename*=UTF-8''report.zip");
  assert.equal(attachmentDisposition('a"b → c.png'), "attachment; filename=\"a_b _ c.png\"; filename*=UTF-8''a%22b%20%E2%86%92%20c.png");
});
