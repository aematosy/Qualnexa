import assert from "node:assert/strict";
import { test } from "node:test";

import { viewOf } from "./view.mjs";

const ready = { status: "ready", version: { engineVersion: "0.2.0" } };
const none = { status: "none" };
const cloud = { status: "online", server: "https://qualnexa.onrender.com", name: "Mac" };
/** Without the two lines of Qualnexa, which have a test of their own. */
function agentView(agent) {
  const { facts, connect: _connect, canCancel: _cancel, ...rest } = viewOf({ agent, cloud });
  return { facts: facts.slice(2), ...rest };
}

test("the version is shown and a folder can be chosen only with the engine ready", () => {
  assert.deepEqual(agentView({ engine: { status: "starting" }, folder: null, discovery: none }), { facts: [["Engine", "Starting…"]], problem: "", canSelect: false, canRetry: false });
  assert.deepEqual(agentView({ engine: ready, folder: null, discovery: none }), { facts: [["Engine", "Ready"], ["Version", "0.2.0"]], problem: "", canSelect: true, canRetry: false });
});

test("an engine that ended says why, once, and can be started again", () => {
  const view = agentView({ engine: { status: "failed", message: "The engine stopped." }, folder: "/a", discovery: { status: "failed", message: "The engine stopped." } });
  assert.deepEqual(view, { facts: [["Engine", "Not running"], ["Folder", "/a"]], problem: "The engine stopped.", canSelect: false, canRetry: true });
});

test("what was found is shown in the words of its framework", () => {
  const project = {
    name: "shop", frameworks: [{ name: "Playwright", version: "^1.50.0" }], runtimes: [{ type: "NODE", version: "22" }], buildTools: [],
    tests: { total: 3, groups: [{ test: "Test", tests: 3, container: "Spec", containers: 1 }] },
  };
  assert.deepEqual(agentView({ engine: ready, folder: "/shop", discovery: { status: "found", project } }).facts.slice(2), [
    ["Folder", "/shop"], ["Project", "shop"], ["Framework", "Playwright ^1.50.0"], ["Runtime", "Node.js 22"], ["Build tool", "Not detected"], ["Tests", "3 tests in 1 spec"],
  ]);
});

test("a folder that cannot be read shows its problem and nothing invented", () => {
  const view = agentView({ engine: ready, folder: "/x", discovery: { status: "failed", message: "No known test framework was found in this folder." } });
  assert.deepEqual(view.facts.map(([name]) => name), ["Engine", "Version", "Folder"]);
  assert.match(view.problem, /No known/);
  assert.ok(view.canSelect);
});

test("each state of the connection says what can be done", () => {
  const view = (part) => viewOf({ agent: { engine: ready, folder: null, discovery: none }, cloud: { ...cloud, ...part } });
  assert.deepEqual(view({}).facts.slice(0, 2), [["Qualnexa", "Connected to qualnexa.onrender.com"], ["Computer", "Mac"]]);
  assert.deepEqual([view({}).connect, view({}).canCancel], [undefined, false]);
  for (const [status, label, button, cancel] of [
    ["disconnected", "Not connected", "Connect to Qualnexa", false], ["pairing", "Press Allow in your browser", "Open the browser again", true],
    ["expired", "Pairing expired", "Try Again", false], ["offline", "Connecting…", undefined, false], ["revoked", "Disconnected from Qualnexa", "Connect to Qualnexa", false],
  ]) assert.deepEqual([view({ status }).facts[0][1], view({ status }).connect, view({ status }).canCancel], [label, button, cancel]);
  assert.equal(view({ status: "offline", message: "Qualnexa answered 503." }).problem, "Qualnexa answered 503.");
});
