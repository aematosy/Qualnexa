import assert from "node:assert/strict";
import { test } from "node:test";

import { versionChoices } from "./tool-versions.ts";

test("lists what the computer has first, once per version, and the rest apart", () => {
  const { installed, others } = versionChoices("JAVA", {
    checkedAt: "", tools: [], downloadable: { JAVA: ["21", "17", "11"] },
    runtimes: [
      { type: "JAVA", version: "1.8.0_402", origin: "COMPUTER", isDefault: false },
      { type: "JAVA", version: "21.0.2", origin: "COMPUTER", isDefault: true },
      { type: "JAVA", version: "21.0.13", origin: "COMPUTER", isDefault: false },
      { type: "PYTHON", version: "3.12.1", origin: "COMPUTER", isDefault: true },
    ],
  });
  assert.deepEqual(installed.map((item) => item.value), ["21", "8"]);
  assert.equal(installed[0]?.label, "21.0.2 (default)");
  assert.deepEqual(others.map((item) => item.value), ["17", "11"]);
});
