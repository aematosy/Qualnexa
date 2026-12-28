import assert from "node:assert/strict";
import { test } from "node:test";

import { hideLocalPaths } from "./local-paths.js";

test("the folders of a computer are left out, and the addresses of a web stay", () => {
  assert.equal(hideLocalPaths("at /Users/ana/work/shop/tests/a.spec.ts:4:3"), "at a.spec.ts:4:3");
  assert.equal(hideLocalPaths("in C:\\Users\\ana\\shop\\a.java and file:///home/ana/shop/b.html"), "in a.java and b.html");
  assert.doesNotMatch(hideLocalPaths("/Users/ana maria/shop/a.ts /home/ana"), /ana/);
  for (const same of ["GET /api/orders/7 returned 500", "https://shop.test/home/a/b", "tests/cart.spec.ts:4"]) assert.equal(hideLocalPaths(same), same);
  const started = Date.now();
  hideLocalPaths(`/tmp/${"a/".repeat(20_000)}`);
  hideLocalPaths("/tmp".repeat(20_000));
  assert.ok(Date.now() - started < 1_000);
});
