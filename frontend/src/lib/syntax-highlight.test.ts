import assert from "node:assert/strict";
import { test } from "node:test";

import { highlight, highlightStep } from "./syntax-highlight.ts";

const kinds = (code: string, language: Parameters<typeof highlight>[1]) =>
  highlight(code, language).map((line) => line.filter((token) => token.kind !== "plain").map((token) => `${token.kind}:${token.text}`));

test("Gherkin keywords, tags, parameters, strings and tables", () => {
  assert.deepEqual(kinds("  @smoke @api\n  Scenario Outline: Filtrar por <name>\n    And param <name> = 'x'\n    | a | 'b' |\n  # nota", "gherkin"), [
    ["tag:@smoke", "tag:@api"],
    ["keyword:Scenario Outline:", "param:<name>"],
    ["keyword:And", "param:<name>", "string:'x'"],
    ["table:|", "table:|", "string:'b'", "table:|"],
    ["comment:  # nota"],
  ]);
});

test("TypeScript and Python lines keep their text and mark the basics", () => {
  const line = "test('adds @smoke', async () => { // check";
  assert.equal(highlight(line, "typescript")[0]?.map((token) => token.text).join(""), line);
  assert.deepEqual(kinds(line, "typescript")[0], ["keyword:test", "string:'adds @smoke'", "keyword:async", "comment:// check"]);
  assert.deepEqual(kinds("@pytest.mark.smoke\ndef test_total():\n    assert 1 == 1  # ok", "python"), [
    ["decorator:@pytest.mark.smoke"],
    ["keyword:def"],
    ["keyword:assert", "number:1", "number:1", "comment:# ok"],
  ]);
});

test("a step of a report keeps its words and marks the Gherkin one", () => {
  const karate = highlightStep({ prefix: "Then", keyword: "status", text: "201" });
  assert.deepEqual(karate.filter((token) => token.text !== " ").map((token) => [token.kind, token.text]), [["keyword", "Then"], ["action", "status"], ["number", "201"]]);
  assert.equal(highlightStep({ keyword: "Dado", text: "un usuario 'ana'" }).map((token) => token.text).join(""), "Dado un usuario 'ana'");
  assert.deepEqual(highlightStep({ text: "print x" })[0], { kind: "keyword", text: "*" });
});
