/**
 * Qualnexa Agent connected to a published Qualnexa: Allow, presence, restarts,
 * a server that goes down, and Disconnect. A real server with PostgreSQL and
 * the real connection of the Agent, with the safe place of this system.
 *
 *   npm --prefix frontend run build
 *   cargo build --example link --manifest-path agent/app/src-tauri/Cargo.toml
 *   PGBIN=<folder of initdb> node e2e/agent_pairing_e2e.mjs
 *
 * It uses a name of its own in the safe place, and leaves nothing there.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Person, Published, stop, until } from "./published.mjs";

const repository = dirname(dirname(fileURLToPath(import.meta.url)));
const program = join(repository, "agent/app/src-tauri/target/debug/examples", process.platform === "win32" ? "link.exe" : "link");
assert.ok(existsSync(program), "Build it first: cargo build --example link");
const base = mkdtempSync(join(tmpdir(), "qualnexa-pairing-"));
const VAULT = `com.qualnexa.agent.e2e-${process.pid}`;
let published, said = "";
const ok = (text) => console.log(`OK  ${text}`);

/** The Agent of one computer. */
class Agent {
  constructor(name) { this.home = join(base, name); this.vault = `${VAULT}-${name}`; mkdirSync(this.home); }
  open() {
    this.said = [];
    this.app = spawn(program, [published.url, this.home, this.vault], { stdio: ["pipe", "pipe", "inherit"] });
    createInterface({ input: this.app.stdout }).on("line", (line) => { said += line; this.said.push(JSON.parse(line)); });
    return this;
  }
  order(text) { this.app.stdin.write(`${text}\n`); }
  is = (status, seconds) => until(() => `the Agent to be ${status}: ${JSON.stringify(this.said)}`, () => this.said.findLast((one) => one.status)?.status === status, seconds);
  /** What the browser that it opens shows after /#/pair/. */
  async connect() {
    const before = this.said.length;
    this.order("connect");
    const { opened } = await until("the browser", () => this.said.slice(before).find((one) => one.opened));
    assert.ok(opened.startsWith(`${published.url}/#/pair/`));
    return opened.split("/").at(-1);
  }
  async close() { const ended = new Promise((done) => this.app.once("exit", done)); this.order("stop"); assert.equal(await ended, 0); }
}

const agents = [];
try {
  published = new Published(base, 18197);
  await published.start();
  const admin = await new Person(published).register("admin@qualnexa.test");
  const computers = async () => (await admin.ask("GET", "/api/runners?revoked=true")).body;
  const deviceOf = async (id) => (await computers()).find((one) => one.id === id);
  const statusOf = async (id) => (await deviceOf(id))?.status;
  const allow = async (id) => { const { code, body } = await admin.ask("POST", `/api/runners/pairings/${id}/allow`); assert.equal(code, 200, JSON.stringify(body)); return body.id; };

  // Another computer whose Agent is killed: later nobody says goodbye.
  const killed = new Agent("killed").open();
  const agent = new Agent("mine").open();
  agents.push(killed, agent);
  const killedId = await allow(await killed.connect());
  await killed.is("online");
  await until("the other to be online", async () => await statusOf(killedId) === "ONLINE");

  const pairing = await agent.connect();
  await agent.is("pairing");
  const seen = await admin.ask("GET", `/api/runners/pairings/${pairing}`);
  assert.deepEqual([seen.code, seen.body.status, seen.body.engineVersion], [200, "PENDING", "0.3.0"]);
  assert.equal((await new Person(published).ask("POST", `/api/runners/pairings/${pairing}/allow`)).code, 401);
  assert.equal((await computers()).length, 1);
  ok("the Agent opens the request, and without a session nobody can allow it");

  const id = await allow(pairing);
  await agent.is("online");
  await until("it to be online with its engine", async () => { const one = await deviceOf(id); return one?.status === "ONLINE" && one.engine === "READY"; });
  assert.equal((await admin.ask("POST", `/api/runners/pairings/${pairing}/allow`)).code, 409);
  ok("allowed: the computer is online with its engine ready, and the request does not work twice");

  agent.order("engine-error");
  await until("the engine to fail", async () => { const one = await deviceOf(id); return one.status === "ONLINE" && one.engine === "ERROR"; }, 10);
  agent.order("engine-ready");
  await until("the engine to be ready", async () => (await deviceOf(id)).engine === "READY", 10);
  ok("an engine that dies is told at once, with the computer still online");

  await agent.close();
  assert.equal(await statusOf(id), "OFFLINE");
  agent.open();
  await agent.is("online");
  assert.equal(await statusOf(id), "ONLINE");
  assert.ok(!agent.said.some((one) => one.opened || one.status === "pairing"));
  ok("closed it is offline at once; opened again it is online without asking");

  await published.stop();
  // The Agent notices at its next heartbeat.
  agent.order("engine-error");
  await agent.is("offline");
  await published.start();
  await agent.is("online", 60);
  await until("it to be online again", async () => { const one = await deviceOf(id); return one.status === "ONLINE" && one.engine === "ERROR"; });
  assert.equal((await computers()).length, 2, "it is the same computer");
  ok("the server went down and came back: it is the same computer, without asking");

  // After the server started again: it has to be the minute without heartbeats that ends it.
  await killed.is("online", 60);
  await until("the other to be online again", async () => await statusOf(killedId) === "ONLINE");
  killed.app.kill("SIGKILL");
  const killedAt = Date.now();

  assert.equal((await admin.ask("DELETE", `/api/runners/${id}`)).code, 200);
  assert.equal(await statusOf(id), "REVOKED");
  await agent.is("revoked");
  await agent.close();
  agent.open();
  await sleep(1_500);
  assert.equal(await statusOf(id), "REVOKED");
  assert.ok(!agent.said.some((one) => one.status === "online"));
  ok("disconnected from Qualnexa: the Agent forgets its permission, also after opening it again");

  assert.equal(await allow(await agent.connect()), id);
  await agent.is("online");
  await until("it to be online", async () => await statusOf(id) === "ONLINE");
  ok("allowed again, it is the same computer");

  await until("the one that was killed to be offline", async () => await statusOf(killedId) === "OFFLINE", 70);
  const waited = Math.round((Date.now() - killedAt) / 1000);
  assert.ok(waited >= 38, `only ${waited} s: a heartbeat may be 20 s late`);
  ok(`the one that was killed is offline without heartbeats (seen ${waited} s after)`);

  // Clean the safe place by revoking, as a person would.
  killed.open();
  await killed.is("online");
  const files = [agent, killed].flatMap(({ home }) => readdirSync(home).map((file) => [file, readFileSync(join(home, file), "utf8")]));
  assert.deepEqual(files.map(([name]) => name), ["device.json", "device.json"]);
  for (const text of [published.log, said, ...files.map(([, content]) => content)]) assert.ok(!/qnr_[0-9a-f]{12}_/.test(text), "a credential was written");
  ok("no credential in the files of the Agent nor in what the server and the Agent write");
  for (const one of await computers()) await admin.ask("DELETE", `/api/runners/${one.id}`);
  for (const one of agents) { one.order("engine-ready"); one.order("engine-error"); await one.is("revoked"); }
  console.log("TESTED: the Agent and a published Qualnexa");
} catch (error) {
  console.error(published?.log.slice(-3000));
  throw error;
} finally {
  for (const { app } of agents) await stop(app);
  await published?.end();
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
