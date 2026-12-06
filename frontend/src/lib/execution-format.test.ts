/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  describeSelection,
  formatDuration,
} from "./execution-format.ts";

const feature = "src/test/resources/features/api/auth.feature";

test("describes every kind of selection", () => {
  assert.equal(describeSelection(undefined), "Selection not recorded");
  assert.equal(describeSelection({ type: "ALL" }), "All tests");
  assert.equal(describeSelection({ type: "CONTAINER", containerId: feature }), "auth.feature");
  assert.equal(describeSelection({ type: "TESTS", testIds: [`${feature}:8`] }), "auth.feature:8");
  assert.equal(describeSelection({ type: "TESTS", testIds: [`${feature}:8`, `${feature}:20`] }), "2 tests");
  assert.equal(describeSelection({ type: "LABELS", labels: ["@smoke", "@api"], labelMatch: "ANY" }), "@smoke or @api");
  assert.equal(describeSelection({ type: "LABELS", labels: ["@smoke", "@api"], labelMatch: "ALL" }), "@smoke and @api");
  assert.equal(describeSelection({ type: "LABELS", labels: ["@smoke"], labelMatch: "ANY", containerId: feature }), "@smoke in auth.feature");
});

test("formats durations compactly", () => {
  assert.equal(formatDuration(undefined), "—");
  assert.equal(formatDuration(640), "640 ms");
  assert.equal(formatDuration(11_400), "11s");
  assert.equal(formatDuration(125_000), "2m 5s");
  assert.equal(formatDuration(120_000), "2m");
});

test("selected Examples rows are described", () => {
  assert.equal(
    describeSelection({ type: "TESTS", testIds: ["features/data.feature:8"], exampleLines: { "features/data.feature:8": [14, 15] } }),
    "data.feature:8 · 2 example rows",
  );
});
