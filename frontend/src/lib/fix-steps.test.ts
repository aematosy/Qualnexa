import assert from "node:assert/strict";
import { test } from "node:test";

import { fixSteps } from "./fix-steps.ts";

test("a fix is read as its actions", () => {
  assert.deepEqual(fixSteps("1. Create `.env`\n\n- Run it again\n"), ["Create `.env`", "Run it again"]);
  assert.deepEqual(fixSteps("Use 2.5 seconds, not more."), ["Use 2.5 seconds, not more."]);
});
