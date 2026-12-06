import assert from "node:assert/strict";

import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  afterEach,
  test,
} from "node:test";

import {
  parseJunitXmlResults,
  snapshotReports,
} from "./junit-xml-results-parser.js";

let base: string | undefined;

afterEach(() => {
  if (base) {
    rmSync(base, { recursive: true, force: true });
    base = undefined;
  }
});

function report(directory: string, name: string, tests: number, failures: number): string {
  mkdirSync(directory, { recursive: true });
  const file = join(directory, name);
  writeFileSync(file, `<testsuite name="s" tests="${tests}" failures="${failures}" errors="0" skipped="0" time="1.5"></testsuite>`);
  return file;
}

test("reads reports from a build directory outside the project", async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-junit-"));
  const project = join(base, "project");
  const buildDir = join(base, "cache", "maven-builds", "demo");
  mkdirSync(project);

  report(join(buildDir, "failsafe-reports"), "TEST-Runner.xml", 3, 1);
  // macOS metadata next to the report must not break or count.
  writeFileSync(join(buildDir, "failsafe-reports", "._TEST-Runner.xml"), Buffer.from([0, 5, 22, 7]));

  assert.equal(await parseJunitXmlResults([project]), undefined, "project alone has no reports");

  const result = await parseJunitXmlResults([project, buildDir]);
  assert.deepEqual(result, { total: 3, passed: 2, failed: 1, skipped: 0, flaky: 0, durationMs: 1500, source: "junit-xml", tests: [], failures: [] });
});

test("only reports created or rewritten after the snapshot count, even seconds apart", async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-junit-"));
  const project = join(base, "project");
  const surefire = join(project, "target", "surefire-reports");

  // Written by the previous execution a moment ago: fresh mtime, not ours.
  report(surefire, "TEST-UiTest.xml", 1, 0);
  const rewritten = report(surefire, "TEST-ApiTest.xml", 5, 5);
  const old = new Date(Date.now() - 60 * 1000);
  utimesSync(rewritten, old, old);

  const baseline = await snapshotReports([project]);

  // This execution rewrites one report and creates another.
  report(surefire, "TEST-ApiTest.xml", 2, 1);
  report(surefire, "TEST-NewTest.xml", 1, 0);

  const result = await parseJunitXmlResults([project, join(project, "target")], baseline);

  assert.equal(result?.total, 3, "UiTest from the previous run is ignored; overlapping roots count once");
  assert.equal(result?.failed, 1);
  assert.equal(await parseJunitXmlResults([project], await snapshotReports([project])), undefined, "nothing new");
});
