import assert from "node:assert/strict";

import {
  mkdtempSync,
  rmSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  afterEach,
  beforeEach,
  test,
} from "node:test";

import Fastify from "fastify";
import multipart from "@fastify/multipart";

import {
  useTempDatabase,
} from "../test-support/temp-database.js";

import {
  resetExecutionMemory,
} from "../core/execution/execution-store.js";

import {
  resetLogMemory,
} from "../core/execution/execution-log-store.js";

import {
  saveProject,
} from "../core/project/project-store.js";

import {
  IngestionService,
} from "../core/ingestion/ingestion-service.js";

import {
  ingestRoutes,
  MAX_INGEST_PER_MINUTE,
} from "./ingest-routes.js";
import { updateSettings } from "../core/settings/settings-store.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";
import { run } from "../infrastructure/persistence/database.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
let dataDir: string;
const previousDataDir = process.env.QUALNEXA_DATA_DIR;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "qualnexa-ingest-api-"));
  process.env.QUALNEXA_DATA_DIR = dataDir;
});

afterEach(async () => {
  resetExecutionMemory();
  resetLogMemory();
  await current?.dispose();
  current = undefined;
  rmSync(dataDir, { recursive: true, force: true });
  if (previousDataDir === undefined) delete process.env.QUALNEXA_DATA_DIR;
  else process.env.QUALNEXA_DATA_DIR = previousDataDir;
});

function multipartBody(fields: Record<string, string>, files: { name: string; content: string }[]) {
  const boundary = "----qualnexa-test";
  const parts = [
    ...Object.entries(fields).map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`),
    ...files.map((file) => `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n${file.content}\r\n`),
  ];
  return { payload: `${parts.join("")}--${boundary}--\r\n`, contentType: `multipart/form-data; boundary=${boundary}` };
}

const JUNIT = `<testsuite name="s" tests="2" failures="0" errors="0" skipped="0" time="1"><testcase classname="s" name="a"/><testcase classname="s" name="b"/></testsuite>`;

async function setup() {
  current = await useTempDatabase();
  await saveProject(INITIAL_WORKSPACE, {
    id: "p1", name: "api-tests", source: { type: "LOCAL_PATH", location: "/p/api" }, runtimes: [], buildTools: [], frameworks: [],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 }, environments: [], executionProfiles: [], inspectionStatus: "INSPECTED",
  });

  const app = Fastify();
  await app.register(multipart);
  // Stands in for the session guard: an ADMIN unless the test asks for a MEMBER.
  app.addHook("onRequest", async (request) => {
    request.account = { workspace: INITIAL_WORKSPACE, owner: true,
      id: "u1", email: "admin@example.com", name: "Admin", role: request.headers["x-test-role"] === "MEMBER" ? "MEMBER" : "ADMIN",
      status: "ACTIVE", verified: true, hasPassword: true, providers: [], createdAt: "2026-12-06T00:00:00.000Z",
    };
  });
  await ingestRoutes(app, new IngestionService());

  const created = await app.inject({ method: "POST", url: "/api/projects/p1/ingest-tokens", payload: { name: "ci" } });
  assert.equal(created.statusCode, 201);
  const { token, info } = created.json() as { token: string; info: { id: string } };
  return { app, token, tokenId: info.id };
}

test("publishing needs a valid token and creates one execution per external id", async () => {
  const { app, token, tokenId } = await setup();
  const body = multipartBody({ ciProvider: "gitlab", branch: "develop", commit: "0123456789", environment: "qa", externalId: "gl-55", framework: "junit" }, [{ name: "TEST-s.xml", content: JUNIT }]);

  const anonymous = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { "content-type": body.contentType }, payload: body.payload });
  assert.equal(anonymous.statusCode, 401);

  const first = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { authorization: `Bearer ${token}`, "content-type": body.contentType }, payload: body.payload });
  assert.equal(first.statusCode, 201, first.body);
  const outcome = first.json() as { executionId: string; status: string; tests: { total: number }; duplicate: boolean };
  assert.deepEqual([outcome.status, outcome.tests.total, outcome.duplicate], ["PASSED", 2, false]);

  const retry = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { authorization: `Bearer ${token}`, "content-type": body.contentType }, payload: body.payload });
  assert.equal(retry.statusCode, 200);
  assert.deepEqual([(retry.json() as { executionId: string }).executionId, (retry.json() as { duplicate: boolean }).duplicate], [outcome.executionId, true]);

  const recent = (await app.inject({ method: "GET", url: "/api/ingest/recent" })).json() as { id: string; ci: { branch: string } }[];
  assert.deepEqual(recent.map((item) => [item.id, item.ci.branch]), [[outcome.executionId, "develop"]]);
  assert.deepEqual((await app.inject({ method: "GET", url: "/api/executions/facets" })).json(), { branches: ["develop"], environments: ["qa"] });

  const tokens = (await app.inject({ method: "GET", url: "/api/projects/p1/ingest-tokens" })).json() as { hint: string }[];
  assert.ok(!JSON.stringify(tokens).includes(token));

  const states = async () => ((await app.inject({ method: "GET", url: "/api/integrations" })).json() as { projectId: string; activeKeys: number; keyUsed: boolean; last?: { id: string } }[]).map((item) => [item.projectId, item.activeKeys, item.keyUsed, item.last?.id]);
  assert.deepEqual(await states(), [["p1", 1, true, outcome.executionId]]);

  await app.inject({ method: "DELETE", url: `/api/ingest-tokens/${tokenId}` });
  assert.deepEqual(await states(), []);
  const revoked = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { authorization: `Bearer ${token}`, "content-type": body.contentType }, payload: body.payload });
  assert.equal(revoked.statusCode, 401);
});

test("publications without result files or with invalid metadata are rejected", async () => {
  const { app, token } = await setup();
  const auth = { authorization: `Bearer ${token}` };

  const noFiles = multipartBody({ ciProvider: "github" }, [{ name: "notes.txt", content: "hi" }]);
  const response = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { ...auth, "content-type": noFiles.contentType }, payload: noFiles.payload });
  assert.equal(response.statusCode, 400);
  assert.match(response.body, /No result files/);

  const badUrl = multipartBody({ pipelineUrl: "javascript:alert(1)" }, [{ name: "r.xml", content: JUNIT }]);
  const invalid = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { ...auth, "content-type": badUrl.contentType }, payload: badUrl.payload });
  assert.equal(invalid.statusCode, 400);
  assert.match(invalid.body, /pipelineUrl/);

  const json = await app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: auth, payload: { branch: "main" } });
  assert.equal(json.statusCode, 415);
});

test("a CI-only project is registered once by name and accepts tokens", async () => {
  const { app } = await setup();
  const first = await app.inject({ method: "POST", url: "/api/projects/ci", payload: { name: "Checkout Web" } });
  const again = await app.inject({ method: "POST", url: "/api/projects/ci", payload: { name: "checkout   web" } });
  assert.equal(first.statusCode, 201);
  const project = first.json() as { id: string; source: { type: string; location: string } };
  assert.deepEqual([project.source.type, project.source.location], ["CI", "ci://checkout-web"]);
  assert.equal((again.json() as { id: string }).id, project.id);

  const token = await app.inject({ method: "POST", url: `/api/projects/${project.id}/ingest-tokens`, payload: { name: "gh" } });
  assert.equal(token.statusCode, 201);
  assert.equal((await app.inject({ method: "POST", url: "/api/projects/ci", payload: { name: "***" } })).statusCode, 400);
});

test("only administrators create or revoke ingest tokens", async () => {
  const { app, tokenId } = await setup();

  const create = await app.inject({ method: "POST", url: "/api/projects/p1/ingest-tokens", headers: { "x-test-role": "MEMBER" }, payload: { name: "nope" } });
  assert.equal(create.statusCode, 403);

  const revoke = await app.inject({ method: "DELETE", url: `/api/ingest-tokens/${tokenId}`, headers: { "x-test-role": "MEMBER" } });
  assert.equal(revoke.statusCode, 403);

  const list = await app.inject({ method: "GET", url: "/api/projects/p1/ingest-tokens", headers: { "x-test-role": "MEMBER" } });
  assert.equal(list.statusCode, 200);
  assert.equal((list.json() as Array<{ revokedAt?: string }>)[0]?.revokedAt, undefined);
  await app.close();
});

test("a space that has used its runs of the month keeps none more; publishing the same again still answers", async () => {
  const { app, token } = await setup();
  await run("UPDATE projects SET workspace_id = 'other'");
  await updateSettings({ workspace: INITIAL_WORKSPACE, owner: true }, { QUALNEXA_LIMIT_RUNS_MONTH: 1 }, "owner");
  const publish = async (externalId: string) => {
    const body = multipartBody({ ciProvider: "gitlab", externalId }, [{ name: "TEST-s.xml", content: JUNIT }]);
    return app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { authorization: `Bearer ${token}`, "content-type": body.contentType }, payload: body.payload });
  };
  assert.equal((await publish("1")).statusCode, 201);
  const refused = await publish("2");
  assert.equal(refused.statusCode, 409);
  assert.match(refused.json().message, /this month/);
  assert.equal((await publish("1")).statusCode, 200);
  await app.close();
});

test("published, each project has a limit of publications per minute", async () => {
  process.env.QUALNEXA_HOSTED = "true";
  try {
    const { app, token } = await setup();
    const publish = () => app.inject({ method: "POST", url: "/api/ingest/v1/executions", headers: { authorization: `Bearer ${token}` } });
    for (let index = 0; index < MAX_INGEST_PER_MINUTE; index += 1) assert.equal((await publish()).statusCode, 415);
    const refused = await publish();
    assert.equal(refused.statusCode, 429);
    assert.equal(refused.headers["retry-after"], "60");
  } finally {
    delete process.env.QUALNEXA_HOSTED;
  }
});
