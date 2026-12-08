import assert from "node:assert/strict";
import { test } from "node:test";

import { formatRescanSummary, rescanAvailability } from "./project-rescan.ts";

test("the summary shows the before/after count and the added and removed tests", () => {
  assert.equal(formatRescanSummary({ testsBefore: 42, testsAfter: 45, added: 4, removed: 1 }), "42 → 45 tests · +4 · −1");
});

test("an unchanged catalog says so, in the framework's own word", () => {
  assert.equal(formatRescanSummary({ testsBefore: 1, testsAfter: 1, added: 0, removed: 0 }, "scenario"), "1 scenario · no changes");
});

test("renamed tests count as changes even when the total stays the same", () => {
  assert.equal(formatRescanSummary({ testsBefore: 3, testsAfter: 3, added: 1, removed: 1 }), "3 → 3 tests · +1 · −1");
});

test("only local projects can be re-scanned in place", () => {
  assert.equal(rescanAvailability("LOCAL_PATH"), "AVAILABLE");
  assert.equal(rescanAvailability("GIT"), "AVAILABLE");
  assert.equal(rescanAvailability("LOCAL_UPLOAD"), "REUPLOAD");
  assert.equal(rescanAvailability("CI"), "HIDDEN");
});
