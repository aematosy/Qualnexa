/**
 * The tests of a computer, chosen and run from a published Qualnexa through
 * Qualnexa Agent: folders, runs, logs, results, files, cancel, an engine that
 * dies, an Agent that is closed, and the permission taken away. A real server
 * with PostgreSQL, the real Agent and the packaged engine, on a computer
 * without tools in the PATH.
 *
 *   npm --prefix frontend run build
 *   cargo build --example link --manifest-path agent/app/src-tauri/Cargo.toml
 *   PGBIN=<folder of initdb> node e2e/agent_dispatch_e2e.mjs <folder of the engine> [projects…]
 *
 * E2E_TOOLS keeps the tools that it downloads; with E2E_PORT, two can run at the same time.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Agent } from "./agent-link.mjs";
import { createProject, EXPECTED } from "./demo-projects.mjs";
import { Person, Published, stop, until } from "./published.mjs";

const engine = resolve(process.argv[2] ?? "");
assert.ok(existsSync(join(engine, "version.json")), "Usage: node e2e/agent_dispatch_e2e.mjs <folder of the engine> [projects…]");
const names = process.argv.length > 3 ? process.argv.slice(3) : ["pytest-demo", "playwright-demo", "karate-maven"];
const windows = process.platform === "win32";
const base = realpathSync.native(mkdtempSync(join(tmpdir(), "qualnexa-dispatch-")));
const ok = (text) => console.log(`OK  ${text}`);

// Real paths have spaces and accents.
const work = join(base, "Mis pruebas ñ");
mkdirSync(work);
for (const name of names) createProject(name, join(work, name));
// It lasts, to be interrupted. It leaves written which process it is.
const slow = join(base, "slow");
const pid = join(slow, "pid");
mkdirSync(slow);
writeFileSync(join(slow, "requirements.txt"), "pytest\n");
writeFileSync(join(slow, "test_slow.py"), "import os, time\n\ndef test_slow():\n    print('it began', flush=True)\n    open('pid', 'w').write(str(os.getpid()))\n    time.sleep(120)\n");
const secret = join(base, "secret");
mkdirSync(secret);

const root = process.env.SystemRoot ?? "";
const env = {
  ...process.env, QUALNEXA_TOOLS_DIR: process.env.E2E_TOOLS ?? join(base, "tools"), SHELL: "",
  [windows ? "Path" : "PATH"]: windows ? [join(root, "System32"), root, join(root, "System32", "WindowsPowerShell", "v1.0")].join(";") : "/usr/bin:/bin:/usr/sbin:/sbin",
};
delete env.JAVA_HOME;

const isAlive = (id) => { try { return process.kill(id, 0); } catch { return false; } };
const filesOf = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));

let published, agent;
try {
  published = new Published(base, Number(process.env.E2E_PORT ?? 18197));
  await published.start();
  const admin = await new Person(published).register("admin@qualnexa.test");
  const ask = async (method, path, body) => {
    const answer = await admin.ask(method, path, body);
    assert.ok(answer.code < 300, `${method} ${path}: ${answer.code} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const computer = async () => (await ask("GET", "/api/runners"))[0];
  const ready = () => until("it to work", async () => { const one = await computer(); return one?.online && one.engine === "READY" && one.choosesFolders; });

  agent = new Agent(published, join(base, "agent"), `com.qualnexa.agent.e2e-${process.pid}-dispatch`, engine, env).open();
  await ask("POST", `/api/runners/pairings/${await agent.connect()}/allow`);
  await agent.is("online");
  await ready();
  ok("allowed: the engine works for Qualnexa without anything else");

  /** Projects → Add project → On my computer. */
  const { id: runner } = await computer();
  const choose = async (folder) => {
    const before = agent.said.length;
    const { id } = await ask("POST", `/api/runners/${runner}/folder`);
    await until("the window to choose a folder", () => agent.said.slice(before).some((one) => one.folder === "needed"));
    agent.order(`choose ${folder}`);
    return until("the folder", async () => { const { choosing } = await computer(); return choosing?.id === id && choosing.status !== "OPEN" && (choosing.status !== "ADDED" || choosing.projectId) && choosing; }, 60);
  };
  assert.equal((await choose("")).status, "CANCELLED");
  const refused = await choose(homedir());
  assert.equal(refused.status, "FAILED");
  assert.match(refused.message, /all your files/);
  assert.equal((await choose(secret)).status, "FAILED");
  assert.deepEqual((await computer()).projects, []);
  const projects = {};
  for (const [name, folder] of [...names.map((name) => [name, join(work, name)]), ["slow", slow]]) {
    const { status, projectId, message } = await choose(folder);
    assert.equal(status, "ADDED", message);
    projects[name] = projectId;
  }
  assert.deepEqual((await computer()).projects.map((one) => one.name).sort(), [...names, "slow"].sort());
  await agent.says("its projects", (one) => one.work?.projects.length === names.length + 1);
  ok("the folders are chosen from Qualnexa in the window of the computer; closing it, all the files, and one without tests add nothing");

  const start = async (name, selection = { type: "ALL" }) => (await ask("POST", "/api/executions/jobs", { planId: (await ask("POST", "/api/executions/plan", { projectId: projects[name], selection })).id })).id;
  const job = (id) => ask("GET", `/api/executions/jobs/${id}`);
  const logOf = async (id) => (await ask("GET", `/api/executions/jobs/${id}/logs?after=0&limit=5000`)).entries.map((line) => line.text).join("\n");
  const ended = (id, seconds) => until(() => `${id} to end`, async () => { const one = await job(id); return !["QUEUED", "RUNNING"].includes(one.status) && one; }, seconds);

  for (const name of names) {
    const began = Date.now();
    const id = await start(name);
    let live = false;
    const done = await until(`${name} to end`, async () => {
      const one = await job(id);
      if (one.status === "RUNNING") live ||= (await logOf(id)).length > 0;
      return !["QUEUED", "RUNNING"].includes(one.status) && one;
    }, 600);
    const { status, passed, total } = EXPECTED[name];
    const log = await logOf(id);
    assert.deepEqual([done.status, done.result?.passed, done.result?.total], [status, passed, total], `${name}: ${done.error}\n${log.slice(-4000)}`);
    assert.ok(live, `${name}: its log was not seen while it ran`);
    // Pytest leaves no report by itself.
    assert.equal(done.artifacts.length > 0, name !== "pytest-demo", `${name}: ${done.artifacts.length} files`);
    if (done.artifacts.length > 0) {
      const file = await fetch(`${published.url}/api/executions/jobs/${id}/artifacts/0/download`, { headers: { cookie: admin.cookie } });
      assert.ok(file.ok && (await file.arrayBuffer()).byteLength > 0);
    }
    ok(`${name}: ${status}, ${passed} of ${total}, with its log live and ${done.artifacts.length} files (${Math.round((Date.now() - began) / 1000)} s)`);
  }

  /** Runs the slow one until its test is inside. */
  const running = async () => {
    rmSync(pid, { force: true });
    const id = await start("slow");
    const test = Number(await until("the test to begin", () => existsSync(pid) && readFileSync(pid, "utf8"), 180));
    assert.equal((await job(id)).status, "RUNNING");
    return { id, test };
  };
  const gone = (test) => until("the test to stop", () => !isAlive(test), 15);

  const first = await running();
  await agent.says("what it runs", (one) => one.work?.running === "slow");
  const waiting = await start(names[0]);
  await ask("POST", `/api/executions/jobs/${first.id}/cancel`);
  assert.equal((await ended(first.id)).status, "CANCELLED");
  await gone(first.test);
  assert.equal((await ended(waiting, 120)).status, EXPECTED[names[0]].status);
  ok("cancelled from Qualnexa: the test stops on the computer, and the one that was waiting runs");

  const second = await running();
  const { engineId } = await agent.says("its engine", (one) => one.engineId);
  process.kill(engineId, "SIGKILL");
  const lost = await ended(second.id, 20);
  assert.equal(lost.status, "ERROR");
  assert.match(lost.error, /engine/);
  await gone(second.test);
  const planned = await ask("POST", "/api/executions/plan", { projectId: projects.slow, selection: { type: "ALL" } });
  assert.match(JSON.stringify(planned.readiness), /press Retry/);
  agent.order("retry");
  await ready();
  assert.equal((await ended(await start(names[0]), 120)).status, EXPECTED[names[0]].status);
  ok("the engine is killed: the run ends in ERROR at once and leaves nothing running; Retry, and it works again");

  const third = await running();
  await agent.close();
  assert.equal((await ended(third.id, 5)).status, "CANCELLED");
  await gone(third.test);
  assert.equal((await computer()).online, false);
  agent.open();
  await agent.is("online");
  await ready();
  assert.ok(!agent.said.some((one) => one.opened || one.folder));
  assert.equal((await ended(await start(names[0]), 120)).status, EXPECTED[names[0]].status);
  ok("closed while it runs: cancelled, nothing stays, offline; opened again it works with the same folders, without asking");

  const fourth = await running();
  await ask("DELETE", `/api/runners/${runner}`);
  await agent.is("revoked", 40);
  await gone(fourth.test);
  for (const name of [...names]) assert.ok(statSync(join(work, name)).isDirectory());
  assert.ok(!["QUEUED", "RUNNING"].includes((await job(fourth.id)).status));
  await agent.close();
  ok("disconnected on the web: what it ran stops, and its folders stay");

  const files = filesOf(agent.home);
  assert.ok(files.some((file) => file.endsWith("engine.log")) && files.some((file) => file.endsWith("config.json")));
  for (const [where, text] of [["the server", published.log], ["the Agent", agent.all], ...files.map((file) => [file, readFileSync(file, "latin1")])]) assert.ok(!/qnr_[0-9a-f]{12}_/.test(text), `${where} wrote a credential`);
  ok("no credential in what the server, the Agent and the engine write");
  console.log("TESTED: tests of this computer, run from a published Qualnexa");
} catch (error) {
  console.error(published?.log.slice(-2000));
  const log = join(base, "agent", "engine.log");
  if (existsSync(log)) console.error(readFileSync(log, "utf8").slice(-3000));
  throw error;
} finally {
  await stop(agent?.app);
  await published?.end();
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
