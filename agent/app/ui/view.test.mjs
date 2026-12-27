import assert from "node:assert/strict";
import { test } from "node:test";

import { viewOf } from "./view.mjs";

const ready = { status: "ready", version: { engineVersion: "0.2.0" } };
const none = { status: "none" };
const cloud = { status: "online", server: "https://qualnexa.onrender.com", name: "Mac" };
const agentView = (agent) => viewOf({ agent, cloud });
const some = (view, ...names) => names.map((name) => view[name]);

test("the version is shown and a folder can be chosen only with the engine ready", () => {
  const names = ["engine", "version", "problem", "canSelect", "canRetry"];
  assert.deepEqual(some(agentView({ engine: { status: "starting" }, folder: null, discovery: none }), ...names), ["Starting…", "Test engine", "", false, false]);
  assert.deepEqual(some(agentView({ engine: ready, folder: null, discovery: none }), ...names), ["Ready", "Test engine 0.2.0", "", true, false]);
});

test("an engine that ended says why, once, and can be started again", () => {
  const view = agentView({ engine: { status: "failed", message: "The engine stopped." }, folder: "/a", discovery: { status: "failed", message: "The engine stopped." } });
  assert.deepEqual(some(view, "engine", "folder", "problem", "canSelect", "canRetry"), ["Not running", "/a", "The engine stopped.", false, true]);
});

test("what was found is shown in the words of its framework", () => {
  const project = {
    name: "shop", frameworks: [{ name: "Playwright", version: "^1.50.0" }], runtimes: [{ type: "NODE", version: "22" }], buildTools: [],
    tests: { total: 3, groups: [{ test: "Test", tests: 3, container: "Spec", containers: 1 }] },
  };
  const view = agentView({ engine: ready, folder: "/shop", discovery: { status: "found", project } });
  assert.deepEqual(some(view, "project", "folder", "selectLabel"), ["shop", "/shop", "Change Folder"]);
  assert.deepEqual(view.facts, [["Framework", "Playwright ^1.50.0"], ["Tests", "3 tests in 1 spec"], ["Runtime", "Node.js 22"], ["Build tool", "Not detected"]]);
});

test("a folder that cannot be read shows its problem and nothing invented", () => {
  const view = agentView({ engine: ready, folder: "/x", discovery: { status: "failed", message: "No known test framework was found in this folder." } });
  assert.deepEqual(some(view, "project", "folder", "facts", "canSelect"), ["Test project", "/x", [], true]);
  assert.match(view.problem, /No known/);
});

test("each state of the connection says what can be done", () => {
  const view = (part) => viewOf({ agent: { engine: ready, folder: null, discovery: none }, cloud: { ...cloud, ...part } });
  assert.deepEqual(some(view({}), "title", "computer", "connect", "canCancel"), ["Connected to qualnexa.onrender.com", "Mac", undefined, false]);
  for (const [status, label, button, cancel] of [
    ["disconnected", "Not connected", "Connect to Qualnexa", false], ["pairing", "Press Allow in your browser", "Open the browser again", true],
    ["expired", "Pairing expired", "Try Again", false], ["offline", "Connecting…", undefined, false], ["revoked", "Disconnected from Qualnexa", "Connect to Qualnexa", false],
    ["error", "Not connected", undefined, false],
  ]) assert.deepEqual(some(view({ status }), "title", "connect", "canCancel"), [label, button, cancel]);
  assert.equal(view({ status: "offline", message: "Qualnexa answered 503." }).problem, "Qualnexa answered 503.");
});
