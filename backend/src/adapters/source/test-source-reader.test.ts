import assert from "node:assert/strict";

import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  dirname,
  join,
} from "node:path";

import {
  after,
  test,
} from "node:test";

import {
  parseCsv,
  readTestSource,
} from "./test-source-reader.js";

const root = mkdtempSync(join(tmpdir(), "qualnexa-source-"));
after(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

write("features/data.feature", [
  "@api", // 1
  "Feature: Reservas", // 2
  "", // 3
  "  Background:", // 4
  "    * url base", // 5
  "", // 6
  "  @smoke", // 7
  "  Scenario Outline: Filtrar por <name>", // 8
  "    Given path 'booking'", // 9
  "    And param <name> = <value>", // 10
  "", // 11
  "    Examples:", // 12
  "      | name      | value   |", // 13
  "      | firstname | 'Sally' |", // 14
  "      | lastname  | 'Brown' |", // 15
  "", // 16
  "  @other", // 17
  "  Scenario: Otro", // 18
  "    * print 'x'", // 19
].join("\r\n"));

write("features/csv.feature", "Feature: CSV\n  Scenario Outline: Desde CSV\n    * print '<a>'\n    Examples:\n      | read('classpath:data/rows.csv') |\n");
write("data/rows.csv", "a,b\n1,\"x, y\"\n2,z\n");
write("tests/cart.spec.ts", "import { test } from '@playwright/test';\n\ntest('adds', async () => {\n  expect(1).toBe(1);\n});\n\ntest('other', () => {});\n");
write("tests/test_cart.py", "import pytest\n\n@pytest.mark.smoke\ndef test_total():\n    assert 1 == 1\n\n    assert True\n\ndef test_other():\n    pass\n");

test("a Gherkin scenario comes with its tags, Background and selectable Examples rows", async () => {
  const source = await readTestSource(root, { path: "features/data.feature", line: 8 });
  assert.equal(source.language, "gherkin");
  assert.deepEqual([source.startLine, source.endLine], [7, 15]);
  assert.ok(source.code.startsWith("  @smoke\n  Scenario Outline"));
  assert.ok(!source.code.includes("@other"));
  assert.equal(source.background?.code, "  Background:\n    * url base");
  const [examples] = source.examples;
  assert.deepEqual({ ...examples, version: undefined }, {
    line: 12, name: undefined, header: ["name", "value"], origin: "inline", editable: true, version: undefined,
    rows: [{ line: 14, values: ["firstname", "'Sally'"] }, { line: 15, values: ["lastname", "'Brown'"] }],
  });
  assert.match(examples?.version ?? "", /^[0-9a-f]{16}$/);
});

test("Karate Examples read from a CSV show its rows", async () => {
  const source = await readTestSource(root, { path: "features/csv.feature", line: 2 });
  const [table] = source.examples;
  assert.equal(table?.origin, "file");
  assert.equal(table?.dataFile, "data/rows.csv");
  assert.equal(table?.dataFormat, "csv");
  assert.equal(table?.editable, true);
  assert.deepEqual(table?.header, ["a", "b"]);
  assert.deepEqual(table?.rows.map((row) => row.values), [["1", "x, y"], ["2", "z"]]);
});

test("Playwright and pytest tests show their own block", async () => {
  const playwright = await readTestSource(root, { path: "tests/cart.spec.ts", line: 3 });
  assert.deepEqual([playwright.language, playwright.startLine, playwright.endLine], ["typescript", 3, 5]);

  const pytest = await readTestSource(root, { path: "tests/test_cart.py", line: 4 });
  assert.deepEqual([pytest.language, pytest.startLine, pytest.endLine], ["python", 3, 7]);
  assert.ok(pytest.code.startsWith("@pytest.mark.smoke\ndef test_total"));
});

test("paths outside the project are refused and CSV quotes are handled", async () => {
  await assert.rejects(readTestSource(root, { path: "../etc/passwd", line: 1 }), /outside the project/);
  assert.deepEqual(parseCsv("h\n\"a \"\"b\"\"\"\n"), [["h"], ["a \"b\""]]);
});
