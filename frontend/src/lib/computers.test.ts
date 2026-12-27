import assert from "node:assert/strict";
import { test } from "node:test";
import { lastSeen, systemOf } from "./computers.ts";

test("the system says its architecture when it is known", () => {
  assert.equal(systemOf({ platform: "darwin", arch: "arm64" }), "macOS ARM64");
  assert.equal(systemOf({ platform: "win32", arch: "x64" }), "Windows x64");
  assert.equal(systemOf({ platform: "linux" }), "Linux");
});

test("only one that is there was seen now", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const seen = (status: "ONLINE" | "OFFLINE", minutes: number) => lastSeen({ status, lastSeenAt: new Date(now - minutes * 60_000).toISOString() }, now);
  assert.equal(seen("ONLINE", 0.3), "Now");
  assert.equal(seen("OFFLINE", 0.3), "Less than a minute ago");
  assert.equal(seen("OFFLINE", 5), "5 min ago");
  assert.equal(seen("OFFLINE", 180), "3 h ago");
  assert.equal(lastSeen({ status: "OFFLINE" }, now), "–");
});
