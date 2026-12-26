import assert from "node:assert/strict";
import { test } from "node:test";

import { outcomeOf, pickersFor } from "./folder-picker.js";
import { NoPickerError } from "./share-folder.js";

test("the chosen folder, without what the window adds", () => {
  assert.equal(outcomeOf("darwin", 0, "/Users/ana/mis pruebas ñ/\n", ""), "/Users/ana/mis pruebas ñ");
  assert.equal(outcomeOf("darwin", 0, "/\n", ""), "/");
  assert.equal(outcomeOf("win32", 0, "C:\\Users\\ana\\tests", ""), "C:\\Users\\ana\\tests");
  assert.equal(outcomeOf("win32", 0, "D:\\", ""), "D:\\");
});

test("closing the window is not a failure, and a window that did not open is", () => {
  assert.equal(outcomeOf("darwin", 1, "", "execution error: El usuario ha cancelado. (-128)"), undefined);
  assert.equal(outcomeOf("win32", 3, "", ""), undefined);
  assert.equal(outcomeOf("linux", 1, "", ""), undefined);
  assert.throws(() => outcomeOf("linux", 1, "", "cannot open display: "), NoPickerError);
  assert.throws(() => outcomeOf("win32", 1, "", "Add-Type : not allowed"), /not allowed/);
  assert.throws(() => outcomeOf("darwin", 1, "", ""), NoPickerError);
});

test("a folder is never part of a command that could run", () => {
  const evil = "/tmp/$(touch x)'\"; rm";
  assert.ok(pickersFor("darwin", evil)[0]?.args.at(-1) === evil);
  assert.equal(pickersFor("win32", evil)[0]?.env?.QUALNEXA_PICK_START, evil);
  assert.ok(!pickersFor("win32", evil)[0]?.args.some((value) => value.includes("touch")));
});
