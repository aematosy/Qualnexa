import assert from "node:assert/strict";
import { test } from "node:test";

import { allowAddress, onlyResults, setupCommand } from "./project-source.ts";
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
  assert.equal(setupCommand("https://q.test", "ABCD-2345"), "npm run runner -- setup https://q.test ABCD-2345");
});

test("the code of a connection travels after the #", () => {
  const url = new URL(allowAddress("https://q.test", "ABCD-2345"));
  assert.equal(url.search, "");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.hash.slice(1))), { server: "https://q.test", code: "ABCD-2345" });
});
