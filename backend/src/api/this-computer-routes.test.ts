import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import Fastify, { type FastifyInstance } from "fastify";

import { writeConfig } from "../runner/config.js";
import { CONNECT_PATH, thisComputerRoutes } from "./this-computer-routes.js";

let app: FastifyInstance;
let base: string;
let calls: string[];
const saved = process.env.QUALNEXA_RUNNER_DIR;

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-this-"));
  process.env.QUALNEXA_RUNNER_DIR = base;
  calls = [];
  app = Fastify();
  await thisComputerRoutes(app, {
    connectTo: async (server, code) => {
      calls.push(`connect ${server} ${code}`);
      if (code === "BAD") throw new Error("The code is not valid or has expired.");
      return { server, name: "Laptop" };
    },
    keepRunning: async () => { calls.push("keep"); },
  });
});

afterEach(async () => {
  await app.close();
  rmSync(base, { recursive: true, force: true });
  if (saved === undefined) delete process.env.QUALNEXA_RUNNER_DIR;
  else process.env.QUALNEXA_RUNNER_DIR = saved;
});

const HOST = "127.0.0.1:8080";
const allow = (headers: Record<string, string> = {}, payload: object = { server: "https://q.test", code: "ABCD-2345" }, remoteAddress = "127.0.0.1") =>
  app.inject({ method: "POST", url: CONNECT_PATH, payload, remoteAddress, headers: { host: HOST, origin: `http://${HOST}`, ...headers } });

test("Allow connects this computer and leaves the runner working", async () => {
  const response = await allow();
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), { name: "Laptop" });
  assert.deepEqual(calls, ["connect https://q.test ABCD-2345", "keep"]);
});

test("no other page, name or computer can press Allow", async () => {
  assert.equal((await allow({ origin: "https://evil.test" })).statusCode, 403);
  assert.equal((await allow({ origin: "null" })).statusCode, 403);
  assert.equal((await allow({ host: "evil.test:8080", origin: "http://evil.test:8080" })).statusCode, 403);
  assert.equal((await allow({}, undefined, "192.168.1.20")).statusCode, 403);
  assert.equal((await app.inject({ method: "POST", url: CONNECT_PATH, payload: { server: "https://q.test", code: "A" }, headers: { host: HOST } })).statusCode, 403);
  assert.deepEqual(calls, []);
});

test("a code that no longer works installs nothing", async () => {
  const response = await allow({}, { server: "https://q.test", code: "BAD" });
  assert.equal(response.statusCode, 400);
  assert.match(response.json<{ message: string }>().message, /not valid or has expired/);
  assert.deepEqual(calls, ["connect https://q.test BAD"]);
});

test("the question cannot be framed, and says which Qualnexa it would leave", async () => {
  writeConfig({ server: "https://old.test/<b>", token: "secret-token", folders: [], roots: [] });
  const response = await app.inject({ url: CONNECT_PATH, headers: { host: HOST } });
  assert.equal(response.statusCode, 200);
  assert.match(String(response.headers["content-security-policy"]), /frame-ancestors 'none'/);
  assert.match(response.body, /old\.test\/&#60;b&#62;/);
  assert.doesNotMatch(response.body, /secret-token/);
  assert.equal((await app.inject({ url: CONNECT_PATH, headers: { host: "evil.test" } })).statusCode, 403);
});
