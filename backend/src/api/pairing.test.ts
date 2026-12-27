import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";

import { PAIRING_TTL_MS } from "../core/runners/pairing.js";
import { HEARTBEAT_MS } from "../core/runners/protocol.js";
import { ONLINE_MS, RunnerService, type RunnerInfo } from "../core/runners/runner-service.js";
import { all } from "../infrastructure/persistence/database.js";
import { useTempDatabase } from "../test-support/temp-database.js";
import { redactUrl } from "./auth-guard.js";
import { runnerRoutes } from "./runner-routes.js";
import { registerCiProject } from "../core/project/ci-project.js";
import { getProject, saveProject } from "../core/project/project-store.js";
import { INITIAL_WORKSPACE, type WorkspaceId } from "../core/workspaces/workspace.js";

let database: Awaited<ReturnType<typeof useTempDatabase>>;
let app: FastifyInstance;
let runners: RunnerService;
let now: number;
let account: { workspace: string; email: string; role: "ADMIN" | "MEMBER" } | undefined;
let logged: string[];

beforeEach(async () => {
  database = await useTempDatabase();
  now = Date.now();
  account = { workspace: "initial", email: "admin@team.test", role: "ADMIN" };
  logged = [];
  await startServer();
});
afterEach(async () => {
  await app.close();
  await database.dispose();
});

async function startServer(): Promise<void> {
  app = Fastify({ logger: { level: "trace", stream: { write: (line: string) => { logged.push(line); } }, serializers: { req: (request) => ({ url: redactUrl(request.url) }) } } });
  runners = new RunnerService(() => now);
  await app.register(multipart);
  app.addHook("onRequest", async (request) => { request.account = account as typeof request.account; });
  await runnerRoutes(app, runners);
}

/** An Agent of a computer: what it keeps, and what it sends. */
class Agent {
  readonly device = { deviceId: randomUUID() as string, name: "Ana's Mac", platform: "darwin", arch: "arm64", agentVersion: "0.2.0", engineVersion: "0.3.0" };
  token = "";
  private pending = "";

  private async post(path: string, payload: object = {}, token = this.token) {
    const answer = await app.inject({ method: "POST", url: `/api/runner/v1${path}`, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { code: answer.statusCode, body: answer.json() as Record<string, string> };
  }

  async ask(request?: string): Promise<string> {
    const prefix = randomBytes(6).toString("hex");
    this.pending = `qnr_${prefix}_${randomBytes(32).toString("hex")}`;
    const { code, body } = await this.post("/pairings", { ...this.device, prefix, hash: createHash("sha256").update(this.pending).digest("hex"), request }, "");
    assert.equal(code, 201, JSON.stringify(body));
    return body.id ?? "";
  }

  async status(id: string, token = this.pending) {
    const { code, body } = await this.post(`/pairings/${id}/status`, {}, token);
    if (body.status === "AUTHORIZED") this.token = this.pending;
    return body.status ?? code;
  }

  cancel = (id: string) => this.post(`/pairings/${id}/cancel`, {}, this.pending);
  beat = (more: object = {}, token = this.token) => this.post("/heartbeat", { ...this.device, protocol: 1, engine: "READY", at: new Date(now).toISOString(), ...more }, token);
  goodbye = () => this.post("/goodbye");
}

const web = async (method: "GET" | "POST" | "DELETE", url: string) => {
  const answer = await app.inject({ method, url: `/api/runners${url}` });
  return { code: answer.statusCode, body: answer.json() };
};
const listed = async (): Promise<RunnerInfo[]> => (await web("GET", "?revoked=true")).body;
const only = async (): Promise<RunnerInfo> => {
  const list = await listed();
  assert.equal(list.length, 1);
  return list[0]!;
};

async function connected(): Promise<Agent> {
  const agent = new Agent();
  const id = await agent.ask();
  assert.equal((await web("POST", `/pairings/${id}/allow`)).code, 200);
  assert.equal(await agent.status(id), "AUTHORIZED");
  assert.equal((await agent.beat()).code, 200);
  return agent;
}

test("an Agent asks, an administrator allows it, and only then its credential works", async () => {
  const agent = new Agent();
  const id = await agent.ask();
  assert.ok(id.length >= 32);
  assert.notEqual(id, agent.device.deviceId);
  assert.equal(await agent.status(id), "PENDING");
  assert.deepEqual(await listed(), [], "it is not a computer yet");

  const { body } = await web("GET", `/pairings/${id}`);
  assert.deepEqual([body.status, body.name, body.platform, body.arch], ["PENDING", "Ana's Mac", "darwin", "arm64"]);
  assert.equal(body.deviceId ?? body.hash ?? body.prefix, undefined);

  assert.equal((await web("POST", `/pairings/${id}/allow`)).code, 200);
  assert.equal(await agent.status(id), "AUTHORIZED");
  assert.equal(await agent.status(id), "AUTHORIZED", "the answer may be lost and asked again");
  assert.equal((await only()).status, "OFFLINE", "allowed is not the same as being there");
  assert.equal((await agent.beat()).body.status, "ONLINE");

  const computer = await only();
  assert.deepEqual([computer.status, computer.engine, computer.agentVersion, computer.engineVersion, computer.createdBy], ["ONLINE", "READY", "0.2.0", "0.3.0", "admin@team.test"]);
  assert.ok(!JSON.stringify(computer).includes(agent.device.deviceId));
});

test("a request works once, for 5 minutes, and only for the Agent that began it", async () => {
  const agent = new Agent();
  const used = await agent.ask();
  // Two people at the same time: one allows it.
  const answers = await Promise.all([web("POST", `/pairings/${used}/allow`), web("POST", `/pairings/${used}/allow`)]);
  assert.deepEqual(answers.map(({ code }) => code).toSorted(), [200, 409]);
  assert.equal((await web("POST", `/pairings/${used}/allow`)).code, 409);
  assert.equal((await listed()).length, 1);

  const late = await agent.ask();
  now += PAIRING_TTL_MS;
  assert.equal(await agent.status(late), "EXPIRED");
  const refused = await web("POST", `/pairings/${late}/allow`);
  assert.deepEqual([refused.code, refused.body.code], [409, "pairing_expired"]);
  assert.notEqual(await agent.ask(), late);

  const mine = await agent.ask();
  const other = new Agent();
  await other.ask();
  assert.equal(await agent.status(mine, "qnr_000000000000_x"), 404);
  assert.equal(await other.status(mine), 404);
  await other.cancel(mine);
  assert.equal(await agent.status(mine), "PENDING");

  assert.equal((await web("GET", "/pairings/nothing")).code, 404);
  assert.equal((await web("POST", "/pairings/nothing/allow")).code, 404);
});

test("only an administrator answers, and the answer may be no", async () => {
  const agent = new Agent();
  const id = await agent.ask();
  for (const [who, code] of [[{ workspace: "initial", email: "m@team.test", role: "MEMBER" }, 403], [undefined, 401]] as const) {
    account = who;
    assert.equal((await web("GET", `/pairings/${id}`)).code, code);
    assert.equal((await web("POST", `/pairings/${id}/allow`)).code, code);
    assert.equal((await web("POST", `/pairings/${id}/deny`)).code, code);
  }
  assert.equal(await agent.status(id), "PENDING");
  account = { workspace: "initial", email: "admin@team.test", role: "ADMIN" };
  assert.equal((await web("POST", `/pairings/${id}/deny`)).body.status, "DENIED");
  assert.equal(await agent.status(id), "DENIED");
  assert.equal((await web("POST", `/pairings/${id}/allow`)).code, 409);

  const cancelled = await agent.ask();
  await agent.cancel(cancelled);
  assert.equal((await web("POST", `/pairings/${cancelled}/allow`)).code, 409);
  assert.deepEqual(await listed(), []);
});

test("it is online only while it says so, and its engine is another matter", async () => {
  const agent = await connected();
  now += ONLINE_MS - 1;
  assert.equal((await only()).status, "ONLINE");
  assert.ok(HEARTBEAT_MS * 2 < ONLINE_MS, "a lost heartbeat is not an absence");
  const seen = (await only()).lastSeenAt;
  now += 1;
  const away = await only();
  assert.deepEqual([away.status, away.engine, away.lastSeenAt], ["OFFLINE", undefined, seen]);

  await agent.beat({ engine: "ERROR", engineVersion: undefined });
  const broken = await only();
  assert.deepEqual([broken.status, broken.engine, broken.engineVersion], ["ONLINE", "ERROR", "0.3.0"]);
  await agent.beat();
  assert.equal((await only()).engine, "READY");

  await agent.goodbye();
  assert.equal((await only()).status, "OFFLINE", "closing it does not wait for the minute");

  assert.deepEqual([(await agent.beat({ protocol: 99 })).code, (await only()).status], [426, "ERROR"]);
});

test("a server that restarts keeps the computer, and when it was last seen", async () => {
  const agent = await connected();
  const { id, lastSeenAt } = await only();
  await app.close();
  await startServer();
  const before = await only();
  assert.deepEqual([before.id, before.status, before.lastSeenAt], [id, "OFFLINE", lastSeenAt]);
  assert.equal((await agent.beat()).code, 200);
  assert.deepEqual([(await only()).id, (await only()).status], [id, "ONLINE"]);
});

test("most heartbeats do not write in the database", async () => {
  const agent = await connected();
  const state = () => all("SELECT * FROM runners");
  const before = await state();
  now += HEARTBEAT_MS;
  await agent.beat();
  assert.deepEqual(await state(), before);
  await agent.beat({ agentVersion: "0.2.1" });
  assert.equal((await only()).agentVersion, "0.2.1");
  assert.equal((await agent.beat({ deviceId: randomUUID() })).code, 403, "a credential is of one computer");
});

test("one that is disconnected stops working, and is the same one when it is allowed again", async () => {
  const agent = await connected();
  const { id } = await only();
  const old = agent.token;
  assert.equal((await web("DELETE", `/${id}`)).code, 200);
  assert.deepEqual([(await only()).status, (await web("GET", "")).body.length], ["REVOKED", 0]);
  const refused = await agent.beat();
  assert.deepEqual([refused.code, refused.body.code], [401, "unknown_computer"]);
  assert.equal((await only()).status, "REVOKED");

  const again = await agent.ask();
  assert.equal((await agent.beat({}, old)).code, 401, "asking is not enough");
  await web("POST", `/pairings/${again}/allow`);
  await agent.status(again);
  assert.equal((await agent.beat()).code, 200);
  assert.deepEqual([(await only()).id, (await only()).status], [id, "ONLINE"]);
  assert.equal((await agent.beat({}, old)).code, 401, "the earlier credential does not come back");
});

test("a token that is being looked for while its computer is disconnected is not remembered", async () => {
  const agent = await connected();
  const { id } = await only();
  await app.close();
  await startServer();
  const [beat] = await Promise.all([agent.beat(), web("DELETE", `/${id}`)]);
  assert.ok([200, 401].includes(beat.code));
  assert.equal((await agent.beat()).code, 401);
});

test("no credential is stored nor written in the log", async () => {
  const agent = await connected();
  const id = await agent.ask();
  await agent.status(id);
  await web("GET", `/pairings/${id}`);
  const secret = agent.token.split("_")[2]!;
  assert.ok(!JSON.stringify(await all("SELECT * FROM runners")).includes(secret));
  assert.ok(logged.length > 0);
  assert.ok(!logged.join("").includes(secret));
  assert.ok(!logged.join("").includes(id));
});

test("asking without an end is stopped", async () => {
  const codes: number[] = [];
  for (let time = 0; time < 25; time += 1) {
    codes.push((await app.inject({ method: "POST", url: "/api/runner/v1/pairings", payload: {} })).statusCode);
  }
  assert.ok(codes.includes(429));
});

test("the page that asked finds the request of its Agent, and nobody else's", async () => {
  const agent = new Agent();
  const request = randomUUID();
  const find = async (payload: object) => { const answer = await app.inject({ method: "POST", url: "/api/runners/pairings/find", payload }); return { code: answer.statusCode, body: answer.json() }; };
  assert.deepEqual((await find({ request })).body, {});
  const id = await agent.ask(request);
  assert.equal((await find({ request })).body.id, id);
  assert.deepEqual((await find({ request: randomUUID() })).body, {});
  assert.equal((await find({ request: "short" })).code, 400);
  await agent.cancel(id);
  assert.deepEqual((await find({ request })).body, {}, "one that ended is not shown");
  account = { workspace: "initial", email: "member@team.test", role: "MEMBER" };
  assert.equal((await find({ request })).code, 403);
});

test("a computer that another space allows leaves the earlier one, which keeps its projects", async () => {
  const agent = new Agent();
  const first = await agent.ask();
  assert.equal((await web("POST", `/pairings/${first}/allow`)).code, 200);
  const [runner] = await runners.list(INITIAL_WORKSPACE);
  assert.ok(runner);
  const project = await registerCiProject(INITIAL_WORKSPACE, "of the computer");
  await saveProject(INITIAL_WORKSPACE, { ...project, id: "local", source: { type: "RUNNER", location: `runner:${runner.id}/x` } as typeof project.source });

  account = { workspace: "other", email: "bob@else.test", role: "ADMIN" };
  const second = await agent.ask();
  assert.equal((await web("POST", `/pairings/${second}/allow`)).code, 200);

  const [there] = await runners.list("other" as WorkspaceId);
  assert.ok(there && there.id !== runner.id && there.projects.length === 0);
  assert.equal((await runners.list(INITIAL_WORKSPACE)).length, 0);
  assert.equal((await runners.list(INITIAL_WORKSPACE, true))[0]?.status, "REVOKED");
  assert.equal((await getProject(INITIAL_WORKSPACE, "local"))?.available, false);
  assert.equal(await getProject("other" as WorkspaceId, "local"), undefined);
});
