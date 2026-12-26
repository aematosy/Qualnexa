import assert from "node:assert/strict";
import { test } from "node:test";

import { matchesTestKey, testKeyOf } from "./test-identity.js";

const key = (name: string) => testKeyOf({ suite: "s", name });

test("moving a test to another line keeps its history", () => {
  assert.equal(key("[1:8] creates"), key("[3:40] creates"));
  assert.ok(matchesTestKey({ suite: "s", name: "[3:40] creates" }, "n:s\u001f[1:8] creates"), "keys of earlier versions still work");
  assert.ok(!matchesTestKey({ suite: "other", name: "[1:8] creates" }, key("[1:8] creates")));
});

test("the examples of an outline are different tests", () => {
  assert.notEqual(key("[2.1:36] lists"), key("[2.2:36] lists"));
  assert.equal(key("[2.2:36] lists"), key("[4.2:50] lists"));
  assert.notEqual(key("[1:8]"), key("[2:9]"));
  assert.equal(key("checkout [1] ok"), "n:s\u001fcheckout [1] ok");
});
