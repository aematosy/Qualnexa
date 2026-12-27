import assert from "node:assert/strict";
import { test } from "node:test";

import { onlyResults } from "./project-source.ts";
import { rescanAvailability } from "./project-rescan.ts";

test("only the projects of a connected computer run in a published Qualnexa", () => {
  assert.equal(onlyResults("CI", true), true);
  assert.equal(onlyResults("CI", false), true);
  assert.equal(onlyResults("RUNNER", true), false);
  assert.equal(onlyResults("LOCAL_PATH", true), true);
  assert.equal(onlyResults("LOCAL_PATH", false), false);
  assert.equal(rescanAvailability("RUNNER"), "HIDDEN");
});
