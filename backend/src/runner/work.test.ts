import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { beginWork, clearWork, forgetOldWork, keepWork, KEEP_DAYS, recoverWork, undoWork } from "./work.js";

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

test("an execution begins once, also after its files are deleted", () => {
  const path = beginWork("run-1", "shop");
  assert.equal(path, join(data, "work", "run-1"));
  assert.equal(beginWork("run-1", "shop"), undefined);
  file(data, "work", "run-1", "reports", "job-1");
  const other = file(data, "work", "run-2");
  clearWork("run-1");
  assert.ok(!existsSync(join(data, "work", "run-1")));
  assert.ok(existsSync(other));
  assert.equal(beginWork("run-1", "shop"), undefined, "Qualnexa sends it again");

  assert.ok(beginWork("run-3", "shop"));
  undoWork("run-3");
  assert.ok(beginWork("run-3", "shop"), "nothing of it was started");
});

test("nothing outside of the folder of Qualnexa is deleted", () => {
  const outside = file(base, "project");
  const inside = file(data, "other");
  for (const name of ["..", ".", "", "../../project", "..\\..\\project", join(base, "project"), "a/b"]) {
    assert.throws(() => beginWork(name, "shop"), /identifier/);
    clearWork(name);
    undoWork(name);
  }
  // Links that lead out: an execution, and a whole folder of Qualnexa.
  mkdirSync(join(data, "work"));
  link(join(base, "project"), join(data, "work", "run-1"));
  link(base, join(data, "reports"));
  clearWork("run-1");
  recoverWork(() => undefined);
  forgetOldWork(Date.now() + 1_000 * 86_400_000);
  assert.ok(existsSync(outside) && existsSync(inside));
  // The whole folder of the runs is a link.
  rmSync(join(data, "work"), { recursive: true });
  link(base, join(data, "work"));
  clearWork("project");
  forgetOldWork(Date.now() + 1_000 * 86_400_000);
  assert.ok(existsSync(outside));
});

test("after a crash its files are kept, said once, and expire", () => {
  const database = file(data, "postgres");
  const old = file(data, "reports", "job-of-an-earlier-version");
  beginWork("run-1", "shop");
  const report = file(data, "work", "run-1", "reports", "job-1");
  const messages: string[] = [];
  recoverWork((text) => messages.push(text));
  recoverWork((text) => messages.push(text));

  assert.equal(messages.length, 1);
  assert.match(messages[0] ?? "", /interrupted/);
  assert.ok(existsSync(report));
  assert.ok(!existsSync(database), "the database of earlier versions is not kept");

  const day = 86_400_000;
  forgetOldWork(Date.now() + (KEEP_DAYS - 1) * day);
  assert.ok(existsSync(report) && existsSync(old));
  forgetOldWork(Date.now() + (KEEP_DAYS + 1) * day);
  assert.ok(!existsSync(report) && !existsSync(old));
  assert.equal(keepWork("run-1", "x"), undefined);
  assert.equal(beginWork("run-1", "shop"), undefined, "it is remembered for longer than its files");
});
