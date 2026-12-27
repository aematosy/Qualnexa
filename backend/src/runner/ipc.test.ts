import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, test } from "node:test";

import { createInspectionService } from "../composition.js";
import { RefusedError } from "./client.js";
import { serveAgent } from "./ipc.js";
import { IPC_PROTOCOL } from "./ipc-protocol.js";

interface Answer { protocolVersion: number; messageId: string; type: string; timestamp: string; replyTo?: string; payload?: Record<string, unknown> }

let base: string;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "qualnexa-ipc-")));
});
afterEach(() => {
  delete process.env.QUALNEXA_RUNNER_DIR;
  rmSync(base, { recursive: true, force: true });
});

/** A Playwright project with two tests. */
function project(name = "shop") {
  const path = join(base, name);
  mkdirSync(join(path, "tests"), { recursive: true });
  writeFileSync(join(path, "package.json"), JSON.stringify({ devDependencies: { "@playwright/test": "1.50.0" } }));
  writeFileSync(join(path, "playwright.config.ts"), "export default {};\n");
  writeFileSync(join(path, "tests", "pay.spec.ts"), "import { test } from '@playwright/test';\ntest('pays', async () => {});\ntest('refunds', async () => {});\n");
  return path;
}

type Work = Parameters<typeof serveAgent>[0]["work"];
const untilStopped: Work = ({ signal }) => new Promise((done) => signal.addEventListener("abort", () => done()));

/** An engine with its Agent; `ask` waits for the answer to a message, and `heard` for one that nobody asked for. */
function connected(work: Work = untilStopped) {
  const input = new PassThrough();
  const answers: Answer[] = [];
  const done = serveAgent({
    input, write: (line) => { assert.match(line, /^[^\n]+\n$/); answers.push(JSON.parse(line) as Answer); }, log: () => undefined,
    about: { engineVersion: "9.9.9", nodeVersion: "1", os: "x", arch: "y" }, inspection: createInspectionService(), allowOnly: () => undefined, work,
  });
  let id = 0;
  const send = (type: string, payload?: unknown, protocolVersion = IPC_PROTOCOL) => {
    id += 1;
    input.write(`${JSON.stringify({ protocolVersion, messageId: `a-${id}`, type, timestamp: new Date().toISOString(), payload })}\n`);
    return `a-${id}`;
  };
  const heard = async (what: string, matches: (answer: Answer) => boolean) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 5))) {
      const found = answers.find(matches);
      if (found) return found;
    }
    return assert.fail(`not heard: ${what}`);
  };
  const answerTo = (message: string | undefined) => heard(`the answer to ${message}`, ({ replyTo, type }) => replyTo === message && !["work.state", "folder.needed"].includes(type));
  const ask = (type: string, payload?: unknown, version?: number) => answerTo(send(type, payload, version));
  return { input, answers, done, send, ask, answerTo, heard };
}
const hello = { agentVersion: "0.1.0" };
const codeOf = ({ type, payload }: Answer) => [type, payload?.code];

const access = () => ({ server: "https://qualnexa.test/", token: "qnr_one", directory: join(base, "engine") });

test("it greets, says its version and ends when it is asked to", async () => {
  const { ask, answers, done } = connected();
  assert.deepEqual((await ask("hello", hello)).payload, { engineVersion: "9.9.9" });
  assert.equal((await ask("version")).payload?.nodeVersion, "1");
  assert.equal((await ask("shutdown")).type, "shutdown.complete");
  await done;
  assert.deepEqual(answers.map(({ type }) => type), ["ready", "version", "shutdown.complete"]);
  for (const answer of answers) {
    assert.equal(answer.protocolVersion, IPC_PROTOCOL);
    assert.ok(answer.messageId && !Number.isNaN(Date.parse(answer.timestamp)));
  }
});

test("another version of the protocol ends it; a wrong message does not", async () => {
  const first = connected();
  assert.deepEqual(codeOf(await first.ask("version")), ["error", "NOT_READY"]);
  first.input.write("this is not a message\n");
  assert.deepEqual(codeOf(await first.answerTo(undefined)), ["error", "INVALID_MESSAGE"]);
  await first.ask("hello", hello);
  assert.deepEqual(codeOf(await first.ask("fly")), ["error", "UNKNOWN_TYPE"]);
  assert.deepEqual(codeOf(await first.ask("work.start", { server: "https://qualnexa.test" })), ["error", "INVALID_MESSAGE"]);
  assert.deepEqual(codeOf(await first.ask("work.start", { ...access(), server: "http://qualnexa.test" })), ["error", "CANNOT_WORK"]);
  assert.equal((await first.ask("version")).type, "version");
  first.input.end();
  await first.done;

  const second = connected();
  assert.deepEqual(codeOf(await second.ask("hello", hello, IPC_PROTOCOL + 1)), ["error", "PROTOCOL_MISMATCH"]);
  await second.done;
});

test("it works for one Qualnexa at a time, writes no token, and ends what it was doing on the way out", async () => {
  const begun: string[] = [];
  let now = 0;
  const { ask, send, heard, done, answers, input } = connected(async (options) => {
    begun.push("begin");
    now += 1;
    assert.equal(now, 1, "two at the same time");
    options.onState?.({ projects: ["shop"], running: "shop" });
    await untilStopped(options);
    now -= 1;
    begun.push("end");
  });
  await ask("hello", hello);
  send("work.start", access());
  send("work.start", access());
  const state = await heard("the project", ({ type, payload }) => type === "work.state" && payload?.running === "shop");
  assert.deepEqual(state.payload, { status: "WORKING", projects: ["shop"], running: "shop" });
  // It was allowed again, with another credential.
  send("work.start", { ...access(), token: "qnr_two" });
  for (const end = Date.now() + 5_000; begun.length < 3 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(begun, ["begin", "end", "begin"]);
  assert.ok(!answers.some(({ payload }) => payload?.status === "STOPPED"));
  // The Agent died.
  input.end();
  await done;
  assert.deepEqual(begun, ["begin", "end", "begin", "end"]);
  assert.ok(!JSON.stringify(answers).includes("qnr_"));
  assert.deepEqual(readdirSync(join(base, "engine")), [], "no file has the credential");
});

test("when the work cannot go on it says why, unless it was disconnected; and it can start again", async () => {
  const problems = [new Error("The disk is full."), new RefusedError(401, "Unknown.")];
  const { ask, send, heard, answers, input, done } = connected(async () => { throw problems.shift(); });
  await ask("hello", hello);
  send("work.start", access());
  const first = await heard("the problem", ({ payload }) => payload?.status === "STOPPED");
  assert.equal(first.payload?.message, "The disk is full.");
  send("work.start", access());
  await heard("the other end", (answer) => answer !== first && answer.payload?.status === "STOPPED");
  assert.equal(answers.at(-1)?.payload?.message, undefined);
  input.end();
  await done;
});

test("only what a person chose is read, and nothing that leads outside", async () => {
  let options: Parameters<Work>[0] | undefined;
  const { ask, send, heard, input, done, answers } = connected(async (given) => { options = given; await untilStopped(given); });
  await ask("hello", hello);
  send("work.start", access());
  await heard("the work", () => options !== undefined);
  const { pickFolder, inspection, signal } = options!;
  const pick = async (answer: (id: string) => object) => {
    const before = answers.length;
    const picking = pickFolder!(signal);
    const { payload } = await heard("the question", (one) => answers.indexOf(one) >= before && one.type === "folder.needed");
    send("folder.chosen", { id: "of-another", path: base });
    send("folder.chosen", answer(String(payload?.id)));
    return picking;
  };
  const inspect = (path: string) => inspection.inspect("x", { type: "LOCAL_PATH", location: path });
  const shop = project();
  const other = project("other");

  await assert.rejects(inspect(shop), /not one of those/);
  assert.equal(await pick((id) => ({ id })), undefined);
  await assert.rejects(pick((id) => ({ id, problem: "Choose the folder of a project." })), /Choose the folder/);
  await assert.rejects(pick((id) => ({ id, path: join(base, "nowhere") })), /does not exist/);
  await assert.rejects(pick((id) => ({ id, path: join(shop, "package.json") })), /not a folder/);
  await assert.rejects(pick((id) => ({ id, path: `${shop}/../other` })), /not inside/);
  assert.equal(await pick((id) => ({ id, path: shop })), shop);
  assert.equal((await inspect(shop)).testCatalog.testCount, 2);
  await assert.rejects(inspect(other), /not one of those/);
  await assert.rejects(inspect(`${shop}-2`), /not one of those/);

  const type = process.platform === "win32" ? "junction" : "dir";
  // One that stays inside, and one in a folder of tools, are normal.
  symlinkSync(join(shop, "tests"), join(shop, "same"), type);
  mkdirSync(join(shop, "node_modules"));
  symlinkSync(other, join(shop, "node_modules", "linked"), type);
  await inspect(shop);
  symlinkSync(other, join(shop, "tests", "more"), type);
  await assert.rejects(inspect(shop), /more is a link that leads outside/);
  symlinkSync(other, join(base, "alias"), type);
  await assert.rejects(pick((id) => ({ id, path: join(base, "alias") })), /not inside/);
  input.end();
  await done;
});
