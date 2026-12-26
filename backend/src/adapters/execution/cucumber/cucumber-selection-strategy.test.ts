import assert from "node:assert/strict";

import {
  mkdtempSync,
  rmSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  after,
  test,
} from "node:test";

import type {
  ExecutionPlan,
  ExecutionSelection,
  SelectedTest,
} from "../../../core/execution/model.js";

import {
  CucumberSelectionStrategy,
} from "./cucumber-selection-strategy.js";

// A project without runners of its own: nothing to add to the selection.
const root = mkdtempSync(join(tmpdir(), "qualnexa-cucumber-"));
after(() => rmSync(root, { recursive: true, force: true }));

const strategy = new CucumberSelectionStrategy("serenity");

function scenario(path: string, line: number): SelectedTest {
  return {
    id: `${path}:${line}`,
    name: `scenario ${line}`,
    containerId: path,
    containerName: path,
    containerType: "Feature",
    path,
    line,
    labels: [],
  };
}

function plan(selection: ExecutionSelection): ExecutionPlan {
  return {
    id: "plan",
    projectId: "p",
    projectName: "P",
    selection,
    selectedTests: [],
    containerCount: 0,
    testCount: 0,
    frameworks: [],
    runtimes: [],
    buildTools: [],
    readiness: [],
    status: "READY",
  };
}

const login = "src/test/resources/features/loginOpenCart.feature";
const register = "src/test/resources/features/registrarUsuario.feature";

test("a feature becomes its path", async () => {
  const override = await strategy.resolve(root, plan({ type: "CONTAINER", containerId: login }), [scenario(login, 11)]);
  assert.deepEqual(override, { properties: { "cucumber.features": login } });
});

test("scenarios are grouped by feature with sorted, unique lines", async () => {
  const override = await strategy.resolve(
    root,
    plan({ type: "TESTS", testIds: [] }),
    [scenario(login, 20), scenario(register, 9), scenario(login, 11), scenario(login, 20)],
  );
  assert.deepEqual(override, { properties: { "cucumber.features": `${login}:11:20,${register}:9` } });
});

test("tags limited to a feature restrict features only; plain tags and ALL are left alone", async () => {
  assert.deepEqual(
    await strategy.resolve(root, plan({ type: "LABELS", labels: ["@Login"], containerId: login }), [scenario(login, 11)]),
    { properties: { "cucumber.features": login } },
  );
  assert.equal(await strategy.resolve(root, plan({ type: "LABELS", labels: ["@Login"] }), [scenario(login, 11)]), undefined);
  assert.equal(await strategy.resolve(root, plan({ type: "ALL" }), [scenario(login, 11)]), undefined);
});
