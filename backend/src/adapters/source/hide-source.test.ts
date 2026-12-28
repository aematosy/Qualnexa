import assert from "node:assert/strict";
import { test } from "node:test";

import { hideCode, hideLocalPaths, hideQuotedCode } from "./hide-source.js";

test("the code that each framework prints is left out, and what failed stays", () => {
  const cases: [string, string, RegExp][] = [
    ["Playwright", "Error: expect(received).toBe(expected)\n\n  12 |   const total = 1;\n> 13 |   expect(total).toBe(2);\n     |                 ^\nReceived: 1", /const total|total\)\.toBe\(2/],
    ["pytest", "def test_total():\n        total = add(1, 1)\n>       assert total == 3\nE       assert 2 == 3\n\ntests/test_cart.py:8: AssertionError", /add\(1|assert total/],
    ["Python traceback", 'Traceback (most recent call last):\n  File "tests/a.py", line 3, in test_a\n    client.login(user)\nValueError: bad user', /client\.login/],
    ["Cucumber", "Scenario: Buy\n  Given a cart with 2 items\n  When I pay\nAssertionError: 500", /cart with 2|I pay/],
    ["Karate", "* def token = call read('x.feature')\nmatch failed: EQUALS", /def token/],
    ["Markdown", "See:\n```js\nawait page.click('#a');\n```\nDone", /page\.click/],
  ];
  for (const [name, text, code] of cases) {
    const shown = hideCode(text);
    assert.doesNotMatch(shown, code, name);
    assert.match(shown, /\[code hidden\]/, name);
    assert.notEqual(shown.replaceAll("[code hidden]", "").trim(), "", name);
  }
  assert.match(hideCode(cases[1]![1]), /assert 2 == 3/);
  assert.equal(hideCode("When the server is down, it retries"), "When the server is down, it retries");
  assert.equal(hideQuotedCode("The locator `#login > a` changed"), "The locator [code hidden] changed");
});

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
