/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatCommandArguments,
  parseCommandArguments,
} from "./command-line.ts";

function parse(text: string): string[] {
  const parsed = parseCommandArguments(text);
  assert.ok(parsed.ok, `expected ${JSON.stringify(text)} to parse`);
  return parsed.arguments;
}

test("splits on whitespace and ignores extra spaces", () => {
  assert.deepEqual(parse("  test   -Dkarate.env=qa\t-B "), ["test", "-Dkarate.env=qa", "-B"]);
  assert.deepEqual(parse(""), []);
});

test("single quotes keep everything literally", () => {
  assert.deepEqual(parse("-c 'echo hola; exit 1'"), ["-c", "echo hola; exit 1"]);
  assert.deepEqual(parse(`'a "b" \\c'`), [`a "b" \\c`]);
});

test("double quotes allow \\\" \\\\ \\$ and \\` escapes only", () => {
  assert.deepEqual(parse(`"say \\"hi\\" \\\\ \\$HOME \\n"`), [`say "hi" \\ $HOME \\n`]);
});

test("backslash outside quotes escapes the next character", () => {
  assert.deepEqual(parse("a\\ b c\\'d"), ["a b", "c'd"]);
});

test("adjacent quoted parts form one argument and empty quotes are an argument", () => {
  assert.deepEqual(parse(`--name="Qualnexa QA"'!' ''`), ["--name=Qualnexa QA!", ""]);
});

test("shell syntax is never interpreted", () => {
  assert.deepEqual(parse("$HOME * ; | && $(whoami)"), ["$HOME", "*", ";", "|", "&&", "$(whoami)"]);
});

test("unclosed quotes are reported", () => {
  assert.deepEqual(parseCommandArguments("-c 'echo"), { ok: false, error: "Unclosed single quote in arguments." });
  assert.deepEqual(parseCommandArguments(`"abc`), { ok: false, error: "Unclosed double quote in arguments." });
});

test("format then parse returns the same arguments", () => {
  const cases: string[][] = [
    ["test", "-Dkarate.env=qa"],
    ["-c", `echo "step 1"; echo fin >&2; exit 3`],
    ["it's", "", "a b", "$HOME", "\\", "tab\there", "new\nline", "--opt=x y"],
  ];

  for (const args of cases) {
    assert.deepEqual(parse(formatCommandArguments(args)), args);
  }

  assert.equal(formatCommandArguments(["test", "-Dkarate.env=qa"]), "test -Dkarate.env=qa");
  assert.equal(formatCommandArguments(["-c", "echo hola"]), "-c 'echo hola'");
});
