import assert from "node:assert/strict";
import { test } from "node:test";

import { connectionsOf } from "./ai-apps.ts";

test("each connection belongs to the app that made it", () => {
  const all = ["Claude", "Claude Code", "Codex", "Visual Studio Code", "Something else"].map((name) => ({ name }));
  assert.deepEqual(connectionsOf("CLAUDE", all).map((item) => item.name), ["Claude", "Claude Code"]);
  assert.deepEqual(connectionsOf("CODEX", all).map((item) => item.name), ["Codex"]);
  assert.deepEqual(connectionsOf("COPILOT", all).map((item) => item.name), ["Visual Studio Code"]);
  assert.deepEqual(connectionsOf("ANTIGRAVITY", all), []);
});
