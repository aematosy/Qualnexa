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

test("reads every report in an explicit directory, whatever its name", async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-junit-"));
  const project = join(base, "project");
  const executionReports = join(base, "data", "reports", "job-1");
  mkdirSync(project);

  report(executionReports, "pytest-junit.xml", 3, 1);

  assert.equal(await parseJunitXmlResults([project]), undefined, "not found without the explicit directory");

  const result = await parseJunitXmlResults([project], await snapshotReports([project]), [executionReports]);
  assert.equal(result?.total, 3);
  assert.equal(result?.failed, 1);
});

test("reads <testsuites> roots with several suites (Playwright, Pytest)", async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-junit-"));
  const reports = join(base, "reports");
  mkdirSync(reports);
  writeFileSync(join(reports, "playwright-junit.xml"), `<testsuites tests="5">
<testsuite name="cart.spec.ts" tests="3" failures="1" skipped="0" errors="0" time="0.1">
<testcase name="adds item" classname="cart.spec.ts" time="0.01"></testcase>
<testcase name="discount" classname="cart.spec.ts" time="0.01"></testcase>
<testcase name="empty" classname="cart.spec.ts" time="0.01"><failure message="expected 1">stack</failure></testcase>
</testsuite>
<testsuite name="checkout.spec.ts" tests="2" failures="0" skipped="0" errors="0" time="0.1">
<testcase name="shipping" classname="checkout.spec.ts" time="0.01"></testcase>
<testcase name="order" classname="checkout.spec.ts" time="0.01"></testcase>
</testsuite>
</testsuites>`);

  const result = await parseJunitXmlResults([], undefined, [reports]);
  assert.deepEqual([result?.total, result?.passed, result?.failed, result?.tests.length, result?.failures.length], [5, 4, 1, 5, 1]);
});

test("per-test results decode XML entities and keep skipped tests out of failures", async () => {
  base = mkdtempSync(join(tmpdir(), "qualnexa-junit-"));
  const reports = join(base, "reports");
  mkdirSync(reports);
  writeFileSync(join(reports, "pytest.xml"), `<?xml version="1.0"?>
<testsuites><testsuite name="pytest" tests="2" failures="1" errors="0" skipped="1" time="0.1">
<testcase classname="tests.test_cart" name="test_negative" time="0.01"><failure message="assert -1 &gt;= 0&#10; +  where -1 = total([-1])">def test_negative():&#10;&gt;   assert total([-1]) &gt;= 0</failure></testcase>
<testcase classname="tests.test_cart" name="test_env" time="0"><skipped message="no env"/></testcase>
</testsuite></testsuites>`);

  const result = await parseJunitXmlResults([], undefined, [reports]);
  assert.ok(result);
  const [failed, skipped] = result.tests;
  assert.equal(failed?.status, "FAILED");
  assert.equal(failed?.failureMessage, "assert -1 >= 0\n +  where -1 = total([-1])");
  assert.equal(failed?.stacktrace, "def test_negative():\n>   assert total([-1]) >= 0");
  assert.equal(skipped?.status, "SKIPPED");
  assert.deepEqual(result.failures.map((failure) => [failure.testName, failure.category]), [["test_negative", "ASSERTION"]]);
});

test("totals come from the test cases when the suite attributes are missing or wrong", async () => {
  const directory = mkdtempSync(join(tmpdir(), "qualnexa-junit-cases-"));
  writeFileSync(join(directory, "TEST-cases.xml"), `<testsuites><testsuite name="checkout" tests="2">
<testcase classname="checkout.spec.ts" name="pays" time="0.1"><failure message="expected 200 but was 500">AssertionError</failure></testcase>
<testcase classname="checkout.spec.ts" name="refunds" time="0.1"/>
<testcase classname="checkout.spec.ts" name="lists" time="0"><skipped/></testcase>
</testsuite></testsuites>`);
  const result = await parseJunitXmlResults([], undefined, [directory]);
  assert.deepEqual([result?.total, result?.passed, result?.failed, result?.skipped], [3, 1, 1, 1]);
});
