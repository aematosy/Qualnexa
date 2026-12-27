import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanEnvironment, pipelineStep, PROVIDERS, secretPlace, stateOf, toolOf, TOOLS, type Tool } from "./pipeline-steps.ts";

test("every step sends the results to this Qualnexa and never writes the key", () => {
  for (const { id } of PROVIDERS) {
    for (const tool of Object.keys(TOOLS) as Tool[]) {
      const { code } = pipelineStep(id, tool, "https://q.example", "qa");
      assert.match(code, /https:\/\/q\.example/);
      assert.match(code, /bash qualnexa-publish\.sh/);
      assert.ok(code.includes(TOOLS[tool].results));
      assert.match(code, /QUALNEXA_ENVIRONMENT[:=] ?"?qa/);
      assert.doesNotMatch(code, /qnx_/);
    }
  }
  assert.doesNotMatch(pipelineStep("github", "maven", "https://q.example", "").code, /ENVIRONMENT/);
  assert.equal(cleanEnvironment('qa"; rm -rf /'), "qarm-rf");
});

test("the tool is the one of the project", () => {
  const project = (ids: string[], builds: string[] = []) => ({ frameworks: ids.map((id) => ({ id })), buildTools: builds.map((type) => ({ type })) });
  assert.equal(toolOf(project(["karate"], ["Maven"])), "maven");
  assert.equal(toolOf(project(["junit"], ["GRADLE"])), "gradle");
  assert.equal(toolOf(project(["cypress"], ["NPM"])), "cypress");
  assert.equal(toolOf(project([])), "any");
});

test("a pipeline receives only with a key and a result", () => {
  assert.equal(stateOf(), "NOT_CONNECTED");
  assert.equal(stateOf({ activeKeys: 0, keyUsed: false, last: {} }), "NOT_CONNECTED");
  assert.equal(stateOf({ activeKeys: 1, keyUsed: false, last: {} }), "WAITING");
  assert.equal(stateOf({ activeKeys: 1, keyUsed: true, last: {} }), "RECEIVING");
  assert.equal(secretPlace("github", "a/b").link, "https://github.com/a/b/settings/secrets/actions/new");
  assert.equal(secretPlace("github", "a/b?x").link, undefined);
});
