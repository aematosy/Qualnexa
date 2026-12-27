import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { one, run } from "../../infrastructure/persistence/database.js";
import { useTempDatabase } from "../../test-support/temp-database.js";
import { appendLogEntries, readLogEntries, resetLogMemory } from "../execution/execution-log-store.js";
import { resetExecutionMemory, saveExecutionJob } from "../execution/execution-store.js";
import type { ExecutionJob } from "../execution/model.js";
import { registerCiProject } from "../project/ci-project.js";
import { listProjects, saveProject } from "../project/project-store.js";
import { registerRunner, revokeRunner } from "../runners/runner-store.js";
import { updateSettings } from "../settings/settings-store.js";
import { filesThatFit, inTurn, LimitReachedError, requireRoomForComputer, requireRoomForRun, usageOf } from "./limits.js";
import { INITIAL_WORKSPACE, newWorkspace, type WorkspaceId } from "./workspace.js";

let database: Awaited<ReturnType<typeof useTempDatabase>>;
beforeEach(async () => { database = await useTempDatabase(); });
afterEach(async () => { resetLogMemory(); resetExecutionMemory(); await database.dispose(); });

const MB = 1024 * 1024;
const full = (error: unknown) => error instanceof LimitReachedError;
const limit = (changes: Record<string, number>) => updateSettings({ workspace: INITIAL_WORKSPACE, owner: true }, changes, "owner");
let next = 0;
const save = (projectId: string, status: ExecutionJob["status"], sizeBytes = 0, now?: number) => saveExecutionJob({
  id: `e${next += 1}`, planId: "p", projectId, projectName: "P", frameworks: [], status, lifecycleStatus: "COMPLETED", trigger: "MANUAL",
  artifacts: sizeBytes ? [{ name: "a.zip", relativePath: "a.zip", sizeBytes }] : [],
}, now);

test("a space has room for some projects; the initial one has no limits", async () => {
  const space = newWorkspace();
  for (const name of ["a", "b", "c", "d", "e"]) await registerCiProject(space, name);
  await assert.rejects(registerCiProject(space, "f"), full);
  await registerCiProject(space, "a");
  for (const name of ["a", "b", "c", "d", "e", "f"]) await registerCiProject(INITIAL_WORKSPACE, name);

  // One that is no longer shared leaves its place, and needs one to come back.
  const [first] = await listProjects(space);
  assert.ok(first);
  await saveProject(space, { ...first, available: false });
  await registerCiProject(space, "f");
  await assert.rejects(saveProject(space, { ...first, available: true }), full);
});

test("two projects at once do not take the same last place", async () => {
  await limit({ QUALNEXA_LIMIT_PROJECTS: 1 });
  const space = newWorkspace();
  const results = await Promise.allSettled([registerCiProject(space, "a"), registerCiProject(space, "b")]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
});

test("computers: the ones that were disconnected do not count", async () => {
  const space = newWorkspace();
  const add = (name: string) => registerRunner(space, { name, platform: "linux", createdBy: "x" });
  const { runner } = await add("one");
  await add("two");
  await assert.rejects(requireRoomForComputer(space), full);
  await revokeRunner(runner.id);
  await requireRoomForComputer(space);
});

test("runs: one at a time, and so many a month", async () => {
  await limit({ QUALNEXA_LIMIT_RUNS_MONTH: 3 });
  const space = newWorkspace();
  const { id } = await registerCiProject(space, "a");

  await save(id, "PASSED", 0, Date.now() - 40 * 86_400_000);
  await save(id, "RUNNING");
  await assert.rejects(requireRoomForRun(space, { atOnce: true }), /at a time/);
  await requireRoomForRun(space, { atOnce: false });
  await save(id, "PASSED");
  await save(id, "FAILED");
  await assert.rejects(requireRoomForRun(space, { atOnce: false }), /this month/);
  await requireRoomForRun(newWorkspace(), { atOnce: true });
  await requireRoomForRun(INITIAL_WORKSPACE, { atOnce: true });
});

test("files that do not fit are left out, also counting runs of earlier versions", async () => {
  await limit({ QUALNEXA_LIMIT_STORAGE_MB: 10 });
  const space = newWorkspace();
  const { id } = await registerCiProject(space, "a");
  const earlier = await save(id, "PASSED", 6 * MB);
  await run("UPDATE executions SET files_bytes = NULL WHERE id = ?", earlier.id);

  const file = (name: string, sizeBytes: number) => ({ name, relativePath: name, sizeBytes });
  const { kept, left } = await filesThatFit(space, [file("video", 5 * MB), file("report", 3 * MB), file("log", 2 * MB)]);
  assert.deepEqual([kept.map((item) => item.name), left.map((item) => item.name)], [["report"], ["video", "log"]]);
  assert.equal((await usageOf(space)).storageBytes, 6 * MB);
  assert.equal((await filesThatFit(INITIAL_WORKSPACE, [file("video", 500 * MB)])).left.length, 0);
  assert.equal((await one<{ size: number }>("SELECT files_bytes::float8 AS size FROM executions WHERE id = ?", earlier.id))?.size, 6 * MB);
});

test("the log of a run stops at its size, and says it once", async () => {
  appendLogEntries("e", ["1234", "5678", "9"].map((text) => ({ stream: "stdout" as const, text })), undefined, 6);
  appendLogEntries("e", [{ stream: "stdout", text: "more" }, { stream: "system", text: "Finished" }], undefined, 6);
  const { entries } = await readLogEntries("e", 0, 10);
  assert.deepEqual(entries.map((entry) => entry.stream), ["stdout", "system", "system"]);
});

test("what is done in turn does not overlap, and a failure does not stop the next", async () => {
  const space: WorkspaceId = newWorkspace();
  const steps: string[] = [];
  const work = (name: string, fails = false) => inTurn(space, async () => {
    steps.push(`${name}+`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    steps.push(`${name}-`);
    if (fails) throw new Error(name);
  });
  await Promise.allSettled([work("a", true), work("b")]);
  assert.deepEqual(steps, ["a+", "a-", "b+", "b-"]);
});
