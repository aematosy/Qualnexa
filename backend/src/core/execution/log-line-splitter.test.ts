import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  LogLineSplitter,
  MAX_LOG_LINE_LENGTH,
} from "./log-line-splitter.js";

test("joins lines split across chunks and keeps streams apart", () => {
  const splitter = new LogLineSplitter();

  assert.deepEqual(splitter.push("stdout", "hel"), []);
  assert.deepEqual(splitter.push("stderr", "err"), []);
  assert.deepEqual(splitter.push("stdout", "lo\nwor"), [{ stream: "stdout", text: "hello" }]);
  assert.deepEqual(splitter.push("stderr", "or\n"), [{ stream: "stderr", text: "error" }]);
  assert.deepEqual(splitter.push("stdout", "ld\n"), [{ stream: "stdout", text: "world" }]);
});

test("emits several lines from one chunk, strips CR and keeps empty lines", () => {
  const splitter = new LogLineSplitter();

  assert.deepEqual(
    splitter.push("stdout", "a\r\n\nb\n").map((line) => line.text),
    ["a", "", "b"],
  );
});

test("flush returns text left without a final newline", () => {
  const splitter = new LogLineSplitter();

  splitter.push("stdout", "done\nno newline");
  splitter.push("stderr", "tail\r");

  assert.deepEqual(splitter.flush(), [
    { stream: "stdout", text: "no newline" },
    { stream: "stderr", text: "tail" },
  ]);
  assert.deepEqual(splitter.flush(), []);
});

test("splits lines longer than the limit, terminated or not", () => {
  const splitter = new LogLineSplitter();
  const long = "x".repeat(MAX_LOG_LINE_LENGTH * 2 + 5);

  const terminated = splitter.push("stdout", `${long}\n`);
  assert.deepEqual(terminated.map((line) => line.text.length), [MAX_LOG_LINE_LENGTH, MAX_LOG_LINE_LENGTH, 5]);

  const unterminated = splitter.push("stdout", long);
  assert.deepEqual(unterminated.map((line) => line.text.length), [MAX_LOG_LINE_LENGTH, MAX_LOG_LINE_LENGTH]);
  assert.deepEqual(splitter.flush().map((line) => line.text.length), [5]);
});
