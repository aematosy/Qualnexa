import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { beginWork, clearWork, forgetOldWork, keepWork, KEEP_DAYS, noteWork, recoverWork } from "./work.js";

let base: string;
let data: string;
const saved = process.env.QUALNEXA_DATA_DIR;
/** A folder with a file; returns the file. */
const file = (...parts: string[]) => {
  mkdirSync(join(...parts), { recursive: true });
  const path = join(...parts, "file.txt");
  writeFileSync(path, "x");
  return path;
};
const link = (to: string, from: string) => symlinkSync(to, from, process.platform === "win32" ? "junction" : "dir");

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "qualnexa-work-")));
  data = join(base, "data");
  mkdirSync(data);
  process.env.QUALNEXA_DATA_DIR = data;
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  if (saved === undefined) delete process.env.QUALNEXA_DATA_DIR;
  else process.env.QUALNEXA_DATA_DIR = saved;
});

test("an execution begins once and its files go when they are confirmed", () => {
  assert.equal(beginWork("run-1"), true);
  assert.equal(beginWork("run-1"), false);
  const mine = [file(data, "artifacts", "job-1"), file(data, "reports", "job-1")];
  const other = file(data, "reports", "job-2");
  clearWork("run-1", "job-1");
  assert.deepEqual([...mine, join(data, "work", "run-1")].map(existsSync), [false, false, false]);
  assert.ok(existsSync(other));
});

test("nothing outside of the folder of Qualnexa is deleted", () => {
  const outside = file(base, "project");
  const inside = file(data, "other");
  for (const name of ["..", ".", "", "../../project", "..\\..\\project", join(base, "project"), "a/b"]) {
    assert.throws(() => beginWork(name), /identifier/);
    clearWork(name, name);
  }
  // Links that lead out: an execution, and a whole folder of Qualnexa.
  mkdirSync(join(data, "artifacts"));
  link(join(base, "project"), join(data, "artifacts", "job-1"));
  link(base, join(data, "reports"));
  clearWork("run-1", "job-1");
  clearWork("run-1", "project");
  const long = Date.now() + (KEEP_DAYS + 1) * 86_400_000;
  forgetOldWork(long);
  // A note that points somewhere else is not followed.
  beginWork("run-2");
  noteWork("run-2", "../../project", "shop");
  recoverWork(() => undefined);
  assert.ok(existsSync(outside) && existsSync(inside));
});

test("after a crash its files are kept together, said once, and expire", () => {
  const database = file(data, "postgres");
  beginWork("run-1");
  noteWork("run-1", "job-1", "shop");
  file(data, "reports", "job-1");
  const messages: string[] = [];
  recoverWork((text) => messages.push(text));
  recoverWork((text) => messages.push(text));

  const kept = join(data, "work", "run-1");
  assert.equal(messages.length, 1);
  assert.match(messages[0] ?? "", /interrupted/);
  assert.ok(existsSync(join(kept, "reports", "file.txt")));
  assert.ok(!existsSync(database), "the database of earlier versions is not kept");

  const old = new Date(Date.now() - (KEEP_DAYS * 24 - 1) * 3_600_000);
  utimesSync(kept, old, old);
  forgetOldWork();
  assert.ok(existsSync(kept));
  utimesSync(kept, new Date(0), new Date(0));
  forgetOldWork();
  assert.ok(!existsSync(kept));
  assert.equal(keepWork("run-1", "x"), undefined);
});
