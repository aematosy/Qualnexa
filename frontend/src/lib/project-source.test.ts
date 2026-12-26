import assert from "node:assert/strict";
import { test } from "node:test";

import { onlyResults, setupCommand } from "./project-source.ts";
import { rescanAvailability } from "./project-rescan.ts";

test("only the projects of a connected computer run in a published Qualnexa", () => {
  assert.equal(onlyResults("CI", true), true);
  assert.equal(onlyResults("CI", false), true);
  assert.equal(onlyResults("RUNNER", true), false);
  assert.equal(onlyResults("LOCAL_PATH", true), true);
  assert.equal(onlyResults("LOCAL_PATH", false), false);
  assert.equal(rescanAvailability("RUNNER"), "HIDDEN");
});

test("the command quotes the folder, also when it was pasted with quotes", () => {
  assert.equal(setupCommand("https://q.test", "ABCD-2345", " '/Users/me/my tests' "), 'npm run runner -- setup https://q.test ABCD-2345 "/Users/me/my tests"');
  assert.equal(setupCommand("https://q.test", "ABCD-2345", ""), "npm run runner -- setup https://q.test ABCD-2345");
});
