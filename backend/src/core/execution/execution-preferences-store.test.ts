import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  getExecutionPreferences,
  saveExecutionPreferences,
} from "./execution-preferences-store.js";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

let current: ReturnType<typeof useTempDatabase> | undefined;

afterEach(() => {
  current?.dispose();
  current = undefined;
});

test("preferences survive a reopen and can be replaced", () => {
  current = useTempDatabase();

  saveExecutionPreferences({
    projectId: "p1",
    jdkPath: "/jdks/21",
    customCommand: {
      executable: "mvn",
      arguments: ["test", "-Dkarate.env=qa"],
      workingDirectory: "/projects/p1",
      environment: { QA: "1" },
      timeoutMinutes: 10,
    },
  });

  current.reopen();

  const stored = getExecutionPreferences("p1");

  assert.equal(stored?.jdkPath, "/jdks/21");
  assert.deepEqual(stored?.customCommand?.arguments, ["test", "-Dkarate.env=qa"]);
  assert.equal(stored?.customCommand?.timeoutMinutes, 10);

  saveExecutionPreferences({ projectId: "p1" });

  assert.deepEqual(getExecutionPreferences("p1"), { projectId: "p1" });
  assert.equal(getExecutionPreferences("other"), undefined);
});
