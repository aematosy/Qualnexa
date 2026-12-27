import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import Fastify from "fastify";

import {
  useTempDatabase,
} from "../test-support/temp-database.js";

import {
  resetExecutionMemory,
  saveExecutionJob,
} from "../core/execution/execution-store.js";

import type {
  ExecutionJob,
} from "../core/execution/model.js";

import {
  analyticsRoutes,
} from "./analytics-routes.js";
import { signedIn } from "../test-support/signed-in.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  resetExecutionMemory();
  await current?.dispose();
  current = undefined;
});

function job(id: string, environment: string, status: "PASSED" | "FAILED", minutesAgo: number): ExecutionJob {
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const failed = status === "FAILED";
  return {
    id, planId: "p", projectId: "web", projectName: "checkout-web", frameworks: ["Playwright"], environment, status,
    lifecycleStatus: "COMPLETED", trigger: "MANUAL", startedAt: at, finishedAt: at, durationMs: 1000, artifacts: [],
    result: {
      total: 1, passed: failed ? 0 : 1, failed: failed ? 1 : 0, skipped: 0, flaky: 0, source: "junit",
      tests: [{ id: "t1", name: "pays", suite: "cart", status, tags: [], durationMs: 500, catalogTestId: "tests/cart.spec.ts:7" }],
      failures: failed ? [{ testId: "t1", testName: "pays", suite: "cart", category: "ASSERTION", message: "boom" }] : [],
    },
  } as ExecutionJob;
}

test("comparison and test history routes", async () => {
  current = await useTempDatabase();
  // Saved in the order they happened: the store orders by creation.
  await saveExecutionJob(job("e2", "qa", "PASSED", 10));
  await new Promise((resolve) => setTimeout(resolve, 5));
  await saveExecutionJob(job("e1", "staging", "FAILED", 5));

  const app = Fastify();
  signedIn(app);
  await analyticsRoutes(app);

  const overview = await app.inject({ method: "GET", url: "/api/analytics/comparison?dimension=environment&days=7&projectId=web" });
  assert.equal(overview.statusCode, 200, overview.body);
  assert.deepEqual(overview.json().values.map((item: { value: string }) => item.value).sort(), ["qa", "staging"]);

  const compared = await app.inject({ method: "GET", url: "/api/analytics/comparison?dimension=environment&days=7&a=qa&b=staging" });
  assert.equal(compared.json().comparison.tests[0].verdict, "REGRESSION");
  assert.equal(compared.json().comparison.tests[0].testKey, "c:tests/cart.spec.ts:7");

  assert.equal((await app.inject({ method: "GET", url: "/api/analytics/comparison?a=qa&b=qa" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/analytics/comparison?a=qa" })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/analytics/comparison?days=5" })).statusCode, 400);

  const history = await app.inject({ method: "GET", url: `/api/analytics/test-history?projectId=web&testKey=${encodeURIComponent("c:tests/cart.spec.ts:7")}` });
  assert.equal(history.statusCode, 200, history.body);
  assert.equal(history.json().entries.length, 2);
  assert.deepEqual(history.json().stats.streak, { outcome: "FAIL", count: 1 });
  assert.equal((await app.inject({ method: "GET", url: "/api/analytics/test-history?projectId=web&testKey=bad" })).statusCode, 400);
  await app.close();
});

test("a saved analysis sees the period as it was when it was written", async () => {
  current = await useTempDatabase();
  await saveExecutionJob(job("before", "qa", "PASSED", 10));
  await new Promise((resolve) => setTimeout(resolve, 10));
  const until = new Date().toISOString();
  await new Promise((resolve) => setTimeout(resolve, 10));
  await saveExecutionJob(job("after", "qa", "FAILED", 5));

  const app = Fastify();
  signedIn(app);
  await analyticsRoutes(app);
  const ids = async (query: string) => (await app.inject({ method: "GET", url: `/api/analytics/reports?days=7&projectId=web${query}` })).json().executions.map((run: { id: string }) => run.id);
  assert.deepEqual(await ids(""), ["after", "before"]);
  assert.deepEqual(await ids(`&until=${encodeURIComponent(until)}`), ["before"]);
  const dashboard = await app.inject({ method: "GET", url: `/api/analytics/dashboard?days=7&until=${encodeURIComponent(until)}` });
  assert.equal(dashboard.json().kpis.executions, 1);
  assert.equal((await app.inject({ method: "GET", url: "/api/analytics/reports?until=yesterday" })).statusCode, 400);
});
