import assert from "node:assert/strict";
import { test } from "node:test";

import { diagnose, logEvent } from "./diagnosis.js";
import { projections } from "./results.js";
import { textWithCode } from "./safe-text.js";

/** Things that look like code and that no list of known formats would recognise. Each one has a mark that must not go out. */
const STRANGE = [
  "MOVE LEAKED TO WS-RESULT.", "PERFORM LEAKED UNTIL DONE", "leaked <- function(x) x * 2", "SELECT leaked FROM accounts WHERE id = 7",
  "return leaked total", "press leaked button then wait then check the total", "Dado un usuario leaked con saldo", "* leaked es igual a 3",
  "(defn leaked [x] (inc x))", "⍵ leaked ← ⍳10", "l\u200beaked = 1; leaked()", "12 leaked | const", "@@ -1,3 +1,4 @@\n+leaked()",
  "<html><body><pre>leaked</pre></body></html>", "{\"files\":{\"a.ts\":\"leaked()\"}}", "bGVha2Vk leaked", "PATH=/usr/bin:/leaked", "DB_LEAKED=hunter2",
  "expected leaked() to be 42 but was 41", "AssertionError: leaked.total == 42", "Timeout 5000ms waiting for leaked.locator('#x')", "status code 500 body: leaked=1",
  "3 passed, 1 failed leaked()", "exit code 1 leaked", "at leaked (/Users/ana/work/shop/a.spec.ts:4:3)", "expected: \"leaked words\"", "TimeoutError: leaked\u2028leaked()",
];
const LEAK = /leaked|hunter2|bGVha2Vk|\/Users|ana\/work|<html|const\b/i;

const run = (message: string) => ({
  id: "r", project: "shop", projectId: "p", status: "FAILED", createdAt: "2026-12-27T00:00:00.000Z", frameworks: ["Playwright"], command: message, error: message,
  selection: { type: "TESTS", testIds: [message], exampleLines: { [message]: [1] } }, environment: "ci", surprise: message, stacktrace: message, steps: [{ text: message }],
  failures: [{ test: "adds", catalogTestId: "tests/a.spec.ts:2", category: "ASSERTION", message, stacktrace: message, source: message }],
});
const analysis = (text: string) => ({
  analysis: { summary: text, risk: "HIGH", nextSteps: [text], extra: text, findings: [{ test: text, catalogTestId: text, verdict: "TEST_BUG", confidence: 1, rootCause: text, evidence: [text], suggestedFix: text, owner: "QA" }, { test: "adds", catalogTestId: "", verdict: "FLAKY", confidence: 0.5, rootCause: text, evidence: [], suggestedFix: text, owner: "QA" }] },
  tests: [{ name: "adds", catalogTestId: "tests/a.spec.ts:2", failureMessage: text }],
});

const PERIOD = { days: 7, from: "2026-12-21", to: "2026-12-27" };
const TEST = { name: "adds", project: "shop", projectId: "p", runs: 1, passes: 1, failures: 0, passedOnRetry: 0, changes: 0, sameCommit: false };
const comparison = (text: string) => {
  const side = { id: "r", status: "FAILED", commit: text, command: text, selection: { type: "TESTS", testIds: [text] } };
  return { project: "shop", projectId: "p", base: { ...side, chosen: "asked" }, run: side, counts: { NEW_FAILURE: 1, FAILS_WITHOUT_BASE: 0, STILL_FAILING: 0, FIXED: 0, SLOWER: 0, NOT_RUN: 0, ADDED: 0, UNCHANGED: 0 }, moreTests: 0, tests: [{ name: "adds", change: "NEW_FAILURE", category: "ASSERTION", message: text, stacktrace: text, suite: text }] };
};

test("nothing that looks strange gets out by an error, a log or an analysis", () => {
  const safe = projections(false);
  for (const text of [...STRANGE, STRANGE.join("\n"), ...STRANGE.map((item) => `Error: it failed\n\n${item}\n    at x`)]) {
    const out = JSON.stringify([
      safe.get_execution(run(text)), safe.list_executions([run(text)]), safe.get_test_history([{ executionId: "r", createdAt: "2026-12-27", status: "FAILED", message: text, source: text }]),
      safe.search_failures([{ category: "ASSERTION", signature: text, key: text, sampleMessage: text, occurrences: 1, testCount: 1, tests: [], projects: ["shop"], lastSeenAt: "2026-12-27T00:00:00.000Z", lastExecutionId: "r" }]),
      safe.compare_runs(comparison(text)), safe.find_flaky_tests({ period: PERIOD, testsChecked: 1, testsWithFewRuns: 0, moreTests: 0, extra: text, tests: [{ ...TEST, message: text, suite: text }] }),
      safe.find_slow_tests({ period: PERIOD, testsMeasured: 1, slowest: [{ ...TEST, medianMs: 1, p95Ms: 1, suite: text }], slowerThanBefore: [], extra: text }),
      safe.get_execution_logs(text), safe.get_execution_logs(`[stderr] ${text}`), safe.get_ai_triage(analysis(text)),
    ]);
    assert.doesNotMatch(out, LEAK, text);
  }
  assert.throws(() => safe.get_test_source("leaked()"));
});

test("what the model of a result does not have does not go out, and what is not of its kind stops it", () => {
  const safe = projections(false);
  assert.doesNotMatch(JSON.stringify(safe.list_projects([{ id: "p", name: "shop", frameworks: [], tests: 1, labels: [], environments: [], location: "/Users/ana/shop", env: { A: "leaked" } }])), LEAK);
  assert.equal(safe.get_execution({ ...run("x"), status: "leaked" }).status, "ERROR");
  assert.throws(() => safe.get_execution({ ...run("x"), exitCode: "leaked" }));
  assert.throws(() => safe.get_execution({ ...run("x"), createdAt: "leaked()" }));
  // What a parametrised test carries in its name.
  const failure = { catalogTestId: "/Users/ana/work/a.py::t", category: "ASSERTION", message: "x" };
  const { failures } = safe.get_execution({ ...run("x"), failures: [{ ...failure, test: "test_total[{'leaked': 1}]" }, { ...failure, test: "[2] leaked()" }, { ...failure, test: "adds\nleaked()" }] });
  assert.deepEqual(failures.map((item) => item.test), ["test_total[…]", "[2] …", "adds"]);
  assert.equal(failures[0]?.catalogTestId, undefined);
});

test("it still says what happened", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(diagnose("Error: expect(received).toBe(expected)\n\nExpected: 42\nReceived: 41\n\n> 4 | expect(total).toBe(42)\n at tests/cart.spec.ts:4:3"))),
    { summary: "What was expected did not happen", expected: "42", actual: "41", file: "cart.spec.ts", line: 4 });
  assert.deepEqual(JSON.parse(JSON.stringify(diagnose(">       assert total == 3\nE       assert 2 == 3\n\ntest_cart.py:8: AssertionError"))),
    { summary: "What was expected did not happen", errorType: "AssertionError", expected: "3", actual: "2", file: "test_cart.py", line: 8 });
  assert.equal(diagnose("TimeoutError: locator.click: Timeout 30000ms exceeded.\nwaiting for locator('#pay')")?.timeoutMs, 30_000);
  assert.equal(diagnose("status code was: 500, expected: 200")?.httpStatus, 500);
  assert.equal(diagnose("something nobody knows"), undefined);
  assert.equal(logEvent("[ERROR] Tests run: 5, Failures: 1, Errors: 0, Skipped: 2, Time elapsed: 3 s"), "Tests run 5, failures 1, errors 0, skipped 2");
  assert.equal(logEvent("  3 passed (4.1s)"), "3 passed");
  assert.equal(logEvent("Error: connect ECONNREFUSED 127.0.0.1:5432"), "The connection was refused");
  const log = projections(false).get_execution_logs("installing\n[stderr] npm error exit code 1\nhello");
  assert.deepEqual(JSON.parse(JSON.stringify(log)), { linesRead: 3, withoutDetail: 2, events: [{ line: 2, stream: "stderr", text: "The process ended with code 1" }] });
  const started = Date.now();
  for (const long of ["Expected ".repeat(500), "A".repeat(4_000), "Aa".repeat(2_000), "/a".repeat(2_000), "timeout ".repeat(500), "<div".repeat(1_000)]) { diagnose(long); logEvent(long); textWithCode(long); }
  assert.ok(Date.now() - started < 1_000);
});

test("with the permission for the code the text goes too, but no secrets, folders, variables or pages", () => {
  const text = "const total = 41;\nat /Users/ana/work/shop/a.spec.ts:4\nDB_HOST=10.0.0.1\nDB_PASS=hunter2\nAuthorization: Bearer abcdefghijklmnop\n<html><body>hello</body></html>";
  const out = projections(true).get_execution(run(text)).failures[0]?.errorDetail ?? "";
  assert.match(out, /const total = 41;\nat a\.spec\.ts:4/);
  assert.doesNotMatch(out, /Users|10\.0\.0\.1|hunter2|abcdefgh|<body|hello/);
});
