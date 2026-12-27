import assert from "node:assert/strict";
import { test } from "node:test";

import { forgetAll, recall, remember } from "./remembered.ts";

function storage(entries: Record<string, string>) {
  Object.defineProperty(entries, "getItem", { value: (key: string) => entries[key] ?? null });
  Object.defineProperty(entries, "setItem", { value: (key: string, value: string) => { entries[key] = value; } });
  Object.defineProperty(entries, "removeItem", { value: (key: string) => { delete entries[key]; } });
  Object.defineProperty(globalThis, "sessionStorage", { value: entries, configurable: true });
  return entries;
}

test("keeps where the person was and forgets it on signing out", () => {
  const entries = storage({ other: "stays" });
  remember("ai.briefing.project", "karate");
  remember("ai.briefing.days", 14);
  assert.equal(recall("ai.briefing.project", null), "karate");
  assert.equal(recall("ai.briefing.days", 7), 14);
  forgetAll();
  assert.equal(recall("ai.briefing.project", null), null);
  assert.deepEqual(Object.keys(entries), ["other"]);
});

test("a damaged value or no storage opens the screen as the first time", () => {
  storage({ "qualnexa-at:ai.tab": "{" });
  assert.equal(recall("ai.tab", "ASK"), "ASK");
  Object.defineProperty(globalThis, "sessionStorage", { get() { throw new Error("blocked"); }, configurable: true });
  assert.equal(recall("ai.tab", "ASK"), "ASK");
  assert.doesNotThrow(() => remember("ai.tab", "TRIAGE"));
});
