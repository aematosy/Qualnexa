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

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;

afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

test("preferences survive a reopen and can be replaced", async () => {
  current = await useTempDatabase();

  await saveExecutionPreferences({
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


  const stored = await getExecutionPreferences("p1");

  assert.equal(stored?.jdkPath, "/jdks/21");
  assert.deepEqual(stored?.customCommand?.arguments, ["test", "-Dkarate.env=qa"]);
  assert.equal(stored?.customCommand?.timeoutMinutes, 10);

  await saveExecutionPreferences({ projectId: "p1" });

  assert.deepEqual(await getExecutionPreferences("p1"), { projectId: "p1" });
  assert.equal(await getExecutionPreferences("other"), undefined);
});
