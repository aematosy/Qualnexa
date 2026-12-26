/**
 * Fills an empty database (DATABASE_URL) with a team that has used Qualnexa
 * for two months, and writes what the load tools need. Usage:
 *   tsx ../perf/seed.mts <users> <data.json>
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { createAccount, createSession } from "../backend/src/core/accounts/account-store.js";
import type { ExecutionJob, ExecutionTestResult } from "../backend/src/core/execution/model.js";
import { saveExecutionJob } from "../backend/src/core/execution/execution-store.js";
import { createIngestToken } from "../backend/src/core/ingestion/ingest-tokens.js";
import { registerCiProject } from "../backend/src/core/project/ci-project.js";
import { closeDatabase, openDatabase } from "../backend/src/infrastructure/persistence/database.js";

const PROJECTS = 8;
const RUNS = 800;
const TESTS = 40;
const DAYS = 60;

const users = Number(process.argv[2]);
await openDatabase({ url: process.env.DATABASE_URL ?? "" });

const projects = [];
for (let index = 0; index < PROJECTS; index += 1) projects.push(await registerCiProject(`Project ${index + 1}`));
const tokens = [];
for (const project of projects) tokens.push((await createIngestToken(project.id, "load")).token);

const runs: string[] = [];
for (let index = 0; index < RUNS; index += 1) {
  const project = projects[index % PROJECTS]!;
  const at = Date.now() - (RUNS - index) * (DAYS * 86_400_000 / RUNS);
  const tests: ExecutionTestResult[] = Array.from({ length: TESTS }, (_, test) => {
    const failed = (index * 7 + test * 13) % 97 < 4;
    return {
      id: `suite${test % 5}:test ${test}`, name: `test number ${test} of the suite`, suite: `suite${test % 5}`, status: failed ? "FAILED" : "PASSED", durationMs: 100 + (index * test) % 900, tags: ["@regression"],
      ...(failed ? { failureMessage: "expected 200 but was 500", stacktrace: "at demo.Test.run(Test.java:42)\n".repeat(15) } : {}),
    };
  });
  const failures = tests.filter((test) => test.status === "FAILED");
  const job: ExecutionJob = {
    id: randomUUID(), planId: "", projectId: project.id, projectName: project.name, frameworks: ["Playwright"], environment: index % 2 ? "staging" : "qa",
    status: failures.length > 0 ? "FAILED" : "PASSED", lifecycleStatus: "COMPLETED", trigger: "CI", ci: { provider: "github", branch: index % 3 ? "main" : "develop", commit: randomUUID().slice(0, 8) },
    startedAt: new Date(at).toISOString(), finishedAt: new Date(at + 60_000).toISOString(), durationMs: 60_000, artifacts: [],
    result: {
      total: TESTS, passed: TESTS - failures.length, failed: failures.length, skipped: 0, flaky: 0, durationMs: 60_000, source: "junit-xml", tests,
      failures: failures.map((test) => ({ testId: test.id, testName: test.name, suite: test.suite, category: "ASSERTION" as const, message: test.failureMessage ?? "" })),
    },
  };
  await saveExecutionJob(job, at);
  runs.push(job.id);
}

const sessions = [];
for (let index = 0; index < users; index += 1) {
  const account = await createAccount({ email: `user${index}@load.test`, name: `User ${index}`, role: index === 0 ? "ADMIN" : "MEMBER", verified: true });
  sessions.push(await createSession(account.id, 1));
}
await closeDatabase();

writeFileSync(process.argv[3]!, JSON.stringify({ sessions, runs: runs.slice(-200), tokens }));
console.log(`${PROJECTS} projects, ${RUNS} runs of ${TESTS} tests and ${users} users.`);
