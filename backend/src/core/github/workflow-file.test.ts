import assert from "node:assert/strict";
import { test } from "node:test";

import { describeWorkflow, workflowValues } from "./workflow-file.js";

test("reads the ways of writing the trigger, and what the workflow asks for", () => {
  assert.equal(describeWorkflow("on: workflow_dispatch").runnable, true);
  assert.equal(describeWorkflow("on: [push, workflow_dispatch]").runnable, true);
  assert.equal(describeWorkflow("on:\n  push:\n  workflow_dispatch:\n").runnable, true);
  assert.equal(describeWorkflow("on: push").runnable, false);
  assert.equal(describeWorkflow("on: [").runnable, false);
  assert.equal(describeWorkflow("").runnable, false);

  const workflow = describeWorkflow(`
on:
  workflow_dispatch:
    inputs:
      tags: { description: Only these, type: string }
      browser: { type: choice, options: [chrome, firefox], default: chrome, required: true }
      retries: { type: number, default: 2 }
      headed: { type: boolean }
      free:
jobs:
  test:
    steps:
      - run: curl $QUALNEXA_URL/api/ingest/v1/executions
`);
  assert.equal(workflow.publishes, true);
  assert.deepEqual(workflow.inputs.map(({ name, type, required }) => [name, type, required]), [["tags", "string", false], ["browser", "choice", true], ["retries", "number", false], ["headed", "boolean", false], ["free", "string", false]]);
  assert.equal(workflow.inputs[2]?.default, "2");

  assert.deepEqual(workflowValues(workflow.inputs, { tags: " @smoke ", browser: "firefox", headed: true, retries: "" }), { values: { tags: "@smoke", browser: "firefox", headed: "true" }, problems: [] });
  assert.equal(workflowValues(workflow.inputs, { browser: "opera", headed: "yes", retries: "many", gone: "1" }).problems.length, 4);
  assert.deepEqual(workflowValues([{ name: "url", type: "string", required: true }], {}).problems, ['"url" is required.']);
});
