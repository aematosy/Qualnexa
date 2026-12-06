import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  parsePlaywrightFile,
} from "./playwright-test-parser.js";

const path = "tests/cart.spec.ts";

const source = [
  `import { expect, test } from "@playwright/test";`, // 1
  ``, // 2
  `test.beforeEach(async ({ page }) => {});`, // 3
  ``, // 4
  `test("adds items @smoke", async () => {`, // 5
  `  await test.step("open cart @notatag", async () => {});`, // 6
  `  test.skip(true, "annotation, not a test");`, // 7
  `});`, // 8
  ``, // 9
  `test("applies a discount", { tag: "@regression" }, async () => {});`, // 10
  ``, // 11
  `test.describe("payments @api", { tag: ["@slow", "@pay"] }, () => {`, // 12
  `  test.describe("cards", () => {`, // 13
  `    test.only("charges a card", async () => {});`, // 14
  `  });`, // 15
  `  // test("commented out", async () => {});`, // 16
  `  /* test("also commented", async () => {}); */`, // 17
  `  test.fixme("refunds { braces } in title", { annotation: { type: "x" } }, async () => {});`, // 18
  `});`, // 19
  ``, // 20
  `test.describe.configure({ mode: "serial" });`, // 21
  `test("outside again", async () => { const s = "test(\\"fake\\", () => {})"; });`, // 22
].join("\n");

const tests = parsePlaywrightFile(source, path);

test("only real tests count, identified by path:line", () => {
  assert.deepEqual(
    tests.map((item) => [item.id, item.name, item.line]),
    [
      [`${path}:5`, "adds items @smoke", 5],
      [`${path}:10`, "applies a discount", 10],
      [`${path}:14`, "charges a card", 14],
      [`${path}:18`, "refunds { braces } in title", 18],
      [`${path}:22`, "outside again", 22],
    ],
  );
});

test("labels come from the title, the tag option and enclosing describes", () => {
  const labels = Object.fromEntries(tests.map((item) => [item.line, item.labels]));

  assert.deepEqual(labels[5], ["@smoke"]);
  assert.deepEqual(labels[10], ["@regression"]);
  assert.deepEqual(labels[14], ["@api", "@slow", "@pay"]);
  assert.deepEqual(labels[18], ["@api", "@slow", "@pay"]);
  assert.deepEqual(labels[22], []);
});

test("the package import is not a label", () => {
  assert.ok(tests.every((item) => !item.labels.includes("@playwright")));
});

test("tag values without @ are normalized and CRLF files keep their lines", () => {
  const crlf = parsePlaywrightFile(
    `import { test } from "@playwright/test";\r\n\r\ntest('x', { tag: 'smoke' }, () => {});\r\n`,
    path,
  );

  assert.deepEqual(crlf, [{ id: `${path}:3`, name: "x", path, line: 3, labels: ["@smoke"] }]);
});
