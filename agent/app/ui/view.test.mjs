import assert from "node:assert/strict";
import { test } from "node:test";

import { viewOf } from "./view.mjs";

const ready = { status: "ready", version: { engineVersion: "0.3.0" } };
const idle = { projects: [] };
const cloud = { status: "online", server: "https://qualnexa.onrender.com", name: "Mac" };
const agentView = (engine, work = idle) => viewOf({ agent: { engine, work }, cloud });
const some = (view, ...names) => names.map((name) => view[name]);

test("the engine says how it is, and one that ended can be started again", () => {
  const names = ["engine", "version", "problem", "canRetry"];
  assert.deepEqual(some(agentView({ status: "starting" }), ...names), ["Starting…", "Test engine", "", false]);
  assert.deepEqual(some(agentView(ready), ...names), ["Ready", "Test engine 0.3.0", "", false]);
  assert.deepEqual(some(agentView({ status: "failed", message: "The engine stopped." }), ...names), ["Not running", "Test engine", "The engine stopped.", true]);
});

test("it shows what can be run from Qualnexa, and what is running", () => {
  assert.deepEqual(some(agentView(ready), "work", "projects"), ["Projects", "Add them in Qualnexa."]);
  assert.deepEqual(some(agentView(ready, { projects: ["shop", "api"], running: "api" }), "work", "projects"), ["Running api", "shop, api"]);
  assert.equal(agentView(ready, { projects: [], message: "The disk is full." }).problem, "The disk is full.");
});

test("each state of the connection says what can be done", () => {
  const view = (part) => viewOf({ agent: { engine: ready, work: idle }, cloud: { ...cloud, ...part } });
  assert.deepEqual(some(view({}), "title", "computer", "connect", "canCancel", "canOpen"), ["Connected to qualnexa.onrender.com", "Mac", undefined, false, true]);
  for (const [status, label, button, cancel] of [
    ["disconnected", "Not connected", "Connect to Qualnexa", false], ["pairing", "Press Allow in your browser", "Open the browser again", true],
    ["expired", "Pairing expired", "Try Again", false], ["offline", "Connecting…", undefined, false], ["revoked", "Disconnected from Qualnexa", "Connect to Qualnexa", false],
    ["error", "Not connected", undefined, false],
  ]) assert.deepEqual(some(view({ status }), "title", "connect", "canCancel", "canOpen"), [label, button, cancel, false]);
  assert.equal(view({ status: "offline", message: "Qualnexa answered 503." }).problem, "Qualnexa answered 503.");
});
