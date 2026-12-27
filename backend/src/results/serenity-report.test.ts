import assert from "node:assert/strict";
import { test } from "node:test";

import type { ExecutionResult } from "../core/execution/model.js";
import { withKarateDetails } from "./karate-report.js";
import { readSerenityOutcome } from "./serenity-report.js";

const step = (description: string, result = "SUCCESS") => ({ description, result, duration: 10, children: [{ description: "opens the browser", result }] });
const result = (...names: string[]) => ({ tests: names.map((name) => ({ id: name, name, suite: "Login", tags: [], durationMs: 5 })) }) as unknown as ExecutionResult;

test("the Gherkin steps of Serenity go to their test", () => {
  const feature = readSerenityOutcome(JSON.stringify({
    title: "Entra", userStory: { storyName: "Login" }, dataTable: { rows: [{}] },
    testSteps: [{ description: "1: Entra", children: [step('Given "Ana" abre la web'), step("Then ve su cuenta", "FAILURE")] }],
  }));
  assert.ok(feature);
  const [found] = withKarateDetails(result("Entra"), [feature]).tests;
  assert.deepEqual(found?.steps?.map(({ keyword, text, status }) => [keyword, text, status]), [["Given", '"Ana" abre la web', "PASSED"], ["Then", "ve su cuenta", "FAILED"]]);
  assert.equal(found?.durationMs, 5);
});

test("each row of Examples has its own steps, and other files are ignored", () => {
  const feature = readSerenityOutcome(JSON.stringify({
    title: "Entra", userStory: { storyName: "Login" }, dataTable: { rows: [{}, {}] },
    testSteps: [{ children: [step("Given a")] }, { children: [step("Given b")] }],
  }));
  assert.ok(feature);
  assert.deepEqual(withKarateDetails(result("Entra - Example #1.2", "Entra"), [feature]).tests.map((item) => item.steps?.[0]?.text), ["b", undefined]);
  assert.equal(readSerenityOutcome("{}"), undefined);
  assert.equal(readSerenityOutcome("null"), undefined);
  assert.equal(readSerenityOutcome("{"), undefined);
});
