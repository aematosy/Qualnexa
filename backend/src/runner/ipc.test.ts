import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, test } from "node:test";

import { createInspectionService } from "../composition.js";
import { serveAgent } from "./ipc.js";
import { IPC_PROTOCOL } from "./ipc-protocol.js";

interface Answer { protocolVersion: number; messageId: string; type: string; timestamp: string; replyTo?: string; payload?: Record<string, unknown> }

let base: string;
let project: string;
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "qualnexa-ipc-")));
  project = join(base, "shop");
  mkdirSync(join(project, "tests"), { recursive: true });
  writeFileSync(join(project, "package.json"), JSON.stringify({ devDependencies: { "@playwright/test": "1.50.0" } }));
  writeFileSync(join(project, "playwright.config.ts"), "export default {};\n");
  writeFileSync(join(project, "tests", "pay.spec.ts"), "import { test } from '@playwright/test';\ntest('pays', async () => {});\ntest('refunds', async () => {});\n");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

/** An engine with its Agent; `ask` waits for the last answer to a message. */
function connected() {
  const input = new PassThrough();
  const answers: Answer[] = [];
  const allowed: string[] = [];
  const done = serveAgent({
    input, write: (line) => { assert.match(line, /^[^\n]+\n$/); answers.push(JSON.parse(line) as Answer); }, log: () => undefined,
    about: { engineVersion: "9.9.9", nodeVersion: "1", os: "x", arch: "y" }, inspection: createInspectionService(), allowOnly: (root) => allowed.push(root),
  });
  let id = 0;
  const send = (type: string, payload?: unknown, protocolVersion = IPC_PROTOCOL) => {
    id += 1;
    input.write(`${JSON.stringify({ protocolVersion, messageId: `a-${id}`, type, timestamp: new Date().toISOString(), payload })}\n`);
    return `a-${id}`;
  };
  const answerTo = async (message: string | undefined) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 5))) {
      const found = answers.find(({ replyTo, type }) => replyTo === message && type !== "discovery.started");
      if (found) return found;
    }
    return assert.fail(`no answer to ${message}`);
  };
  const ask = (type: string, payload?: unknown, version?: number) => answerTo(send(type, payload, version));
  return { input, answers, allowed, done, send, ask, answerTo };
}
const hello = { agentVersion: "0.1.0" };
const codeOf = ({ type, payload }: Answer) => [type, payload?.code];

test("it greets, says its version, finds the tests and ends when it is asked to", async () => {
  const { ask, answers, allowed, done } = connected();
  assert.deepEqual((await ask("hello", hello)).payload, { engineVersion: "9.9.9" });
  assert.equal((await ask("version")).payload?.nodeVersion, "1");

  const found = await ask("discover", { root: project, path: project });
  assert.equal(found.type, "discovery.completed", JSON.stringify(found));
  assert.deepEqual(found.payload?.project, {
    name: "shop", path: project,
    frameworks: [{ id: "playwright", name: "Playwright", ...(found.payload?.project as { frameworks: { version?: string }[] }).frameworks[0]?.version ? { version: (found.payload?.project as { frameworks: { version?: string }[] }).frameworks[0]?.version } : {} }],
    runtimes: (found.payload?.project as { runtimes: unknown }).runtimes, buildTools: (found.payload?.project as { buildTools: unknown }).buildTools,
    tests: { total: 2, groups: [{ framework: "Playwright", container: "Spec", containers: 1, test: "Test", tests: 2 }] },
  });
  assert.deepEqual(allowed, [project], "the engine only reads that folder");

  assert.equal((await ask("shutdown")).type, "shutdown.complete");
  await done;
  assert.deepEqual(answers.map(({ type }) => type), ["ready", "version", "discovery.started", "discovery.completed", "shutdown.complete"]);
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
  assert.deepEqual(codeOf(await first.ask("discover", { path: project })), ["error", "INVALID_MESSAGE"]);
  assert.equal((await first.ask("version")).type, "version");
  first.input.end();
  await first.done;

  const second = connected();
  assert.deepEqual(codeOf(await second.ask("hello", hello, IPC_PROTOCOL + 1)), ["error", "PROTOCOL_MISMATCH"]);
  await second.done;
});

test("only the authorised folder is read, and nothing that leads outside", async () => {
  const { ask, input, done, allowed } = connected();
  await ask("hello", hello);
  const outside = join(base, "other");
  mkdirSync(outside);
  writeFileSync(join(outside, "secret.spec.ts"), "test('x', () => {});");
  const asked = async (root: string, path: string) => (await ask("discover", { root, path })).payload?.code;

  assert.equal(await asked(project, outside), "FOLDER_NOT_ALLOWED");
  assert.equal(await asked(project, `${project}/../other`), "FOLDER_NOT_ALLOWED");
  assert.equal(await asked(project, `${project}-2`), "FOLDER_NOT_FOUND");
  assert.equal(await asked(join(project, "package.json"), join(project, "package.json")), "NOT_A_FOLDER");
  assert.equal(await asked(outside, outside), "NO_FRAMEWORK");

  const type = process.platform === "win32" ? "junction" : "dir";
  symlinkSync(project, join(base, "alias"), type);
  assert.equal(await asked(join(base, "alias"), join(base, "alias")), "FOLDER_NOT_ALLOWED");
  // One that stays inside, and one in a folder of tools, are normal.
  symlinkSync(join(project, "tests"), join(project, "same"), type);
  mkdirSync(join(project, "node_modules"));
  symlinkSync(outside, join(project, "node_modules", "linked"), type);
  assert.equal((await ask("discover", { root: project, path: project })).type, "discovery.completed");
  symlinkSync(outside, join(project, "tests", "more"), type);
  const refused = await ask("discover", { root: project, path: project });
  assert.equal(refused.payload?.code, "FOLDER_NOT_ALLOWED");
  assert.match(String(refused.payload?.message), new RegExp(`^${basename(join(project, "tests"))}.more is a link`));
  assert.deepEqual(allowed, [outside, project]);
  input.end();
  await done;
});
