// Prepares a public staging before its server starts: start command `node e2e/staging/prepare.mjs && node backend/dist/server.js`.
// Its database is a branch (a copy) of the one of production. Here: proves which one it is, migrates it and says what changed,
// removes what could act outside, and adds what the black box test needs. Steps: docs/STAGING.md
import { createHash } from "node:crypto";

const env = process.env;
const stop = (reason) => { console.error(`[staging] STOPPED: ${reason}`); process.exit(1); };

// Before touching anything. A wrong address pasted here would be the one of production.
if (env.QUALNEXA_STAGING !== "true") stop("this is only for staging.");
if (/^qualnexa$/i.test(env.RENDER_SERVICE_NAME ?? "") || /\/\/qualnexa\.onrender\.com/i.test(env.RENDER_EXTERNAL_URL ?? "")) stop("this is the production service.");
const said = env.QUALNEXA_STAGING_DB_HOST?.trim();
const host = URL.canParse(env.DATABASE_URL ?? "") ? new URL(env.DATABASE_URL).hostname : "";
if (!said || host.replace("-pooler", "") !== said) stop("DATABASE_URL is not the staging branch written in QUALNEXA_STAGING_DB_HOST.");
if (Object.keys(env).some((name) => name.startsWith("QUALNEXA_S3_") && env[name])) stop("staging does not use the file storage of production.");

const at = (path) => import(`../../backend/dist/${path}`);
const { all, closeDatabase, one, openDatabase, run, schemaVersion, transaction } = await at("infrastructure/persistence/database.js");
const { MIGRATIONS } = await at("infrastructure/persistence/schema.js");
const { findAccountByEmail, createAccount } = await at("core/accounts/account-store.js");
const { registerCiProject } = await at("core/project/ci-project.js");
const { saveProject } = await at("core/project/project-store.js");
const { saveExecutionJob } = await at("core/execution/execution-store.js");
const { appendLogEntries, flushAllLogs } = await at("core/execution/execution-log-store.js");
const { INITIAL_WORKSPACE, newWorkspace } = await at("core/workspaces/workspace.js");

/** A mark of every table, with the columns that it had: only numbers, never what it contains. */
async function picture(columns) {
  const found = columns ?? Object.groupBy(await all("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2"), (row) => row.t);
  const marks = {};
  for (const [table, list] of Object.entries(found)) {
    if (table === "schema_migrations") continue;
    const rows = `SELECT md5(ROW(${list.map((item) => `"${item.c}"`).join(", ")})::text) AS mark FROM "${table}"`;
    const { total, mark } = await one(`SELECT count(*)::int AS total, md5(coalesce(string_agg(mark, '' ORDER BY mark), '')) AS mark FROM (${rows}) AS marks`);
    marks[table] = { total, mark };
  }
  return { found, marks };
}

// Schema 9 is the one of 1.34.x. Opened with only its migrations, nothing changes in it.
const target = { url: env.DATABASE_URL };
let before;
try {
  await openDatabase(target, MIGRATIONS.slice(0, 9));
  before = await picture();
} catch (error) {
  if (!/newer version/.test(error.message)) stop(`the database could not be opened: ${error.message}`);
}

const since = Date.now();
await openDatabase(target);
if (before) {
  const now = await picture(before.found);
  const different = Object.keys(before.marks).filter((table) => before.marks[table].mark !== now.marks[table].mark || before.marks[table].total !== now.marks[table].total);
  console.log(`[staging] migrated from 9 to ${await schemaVersion()} in ${Date.now() - since} ms. ${Object.keys(before.marks).length} tables compared, ${Object.values(before.marks).reduce((sum, item) => sum + item.total, 0)} rows, changed: ${different.join(", ") || "none"}`);
  if (different.length > 0) stop("the migration changed rows that it should not.");
} else console.log(`[staging] it was already in schema ${await schemaVersion()}`);

const wide = await one("SELECT count(*)::int AS total FROM app_connections c LEFT JOIN app_grants g ON g.id = c.grant_id WHERE g.id IS NULL OR g.user_id <> c.user_id");
const repeated = await one("SELECT count(*)::int AS total FROM (SELECT 1 FROM app_grants GROUP BY user_id, identity HAVING count(*) > 1) AS twice");
const counted = await one("SELECT (SELECT count(*) FROM app_connections)::int AS sessions, (SELECT count(*) FROM app_grants)::int AS apps, (SELECT count(*) FROM app_consents)::int AS history, (SELECT count(*) FROM app_grants WHERE scopes LIKE '%source%')::int AS code");
console.log(`[staging] connections: ${JSON.stringify(counted)}, without their app: ${wide.total}, repeated: ${repeated.total}`);
if (before && (wide.total || repeated.total || counted.code)) stop("the connections were not joined well.");

// The copy brings keys and addresses of the real one: here nobody is told, called or signed in.
await transaction(async () => {
  for (const table of ["notification_deliveries", "notification_rules", "notification_channels", "ingest_tokens", "auth_tokens"]) await run(`DELETE FROM ${table}`);
  await run("DELETE FROM settings WHERE secret = 1");
  if (before) await run("DELETE FROM sessions");
});

// A run with everything that must not go out raw, and another space to try to enter. Invented, and marked to look for it.
const mark = createHash("sha256").update("qualnexa staging").digest("hex").slice(0, 8);
const strange = [
  "Error: Expected 42 but received 41",
  "    at checkout (/Users/marker/private-folder/shop/tests/cart.spec.ts:12:7)",
  "    at C:\\Users\\marker\\private-folder\\shop\\runner.js:88:1",
  "  > 12 |   expect(cartTotalMarker(items)).toBe(42);",
  "  const hiddenSourceMarker = await page.locator('#total').innerText();",
  "DATABASE_PASSWORD_MARKER=fake-password-marker",
  "PATH=/usr/bin:/marker/bin HOME=/Users/marker",
  "<html><body><h1>htmlMarker</h1><script>steal()</script></body></html>",
  `Authorization: Bearer fakeSecretMarker${mark}${mark}${mark}`,
  `api_key: "sk-fakeSecretMarker${mark}${mark}"`,
  "freeLogMarker: the customer Ana said that the cart was odd",
];
/** Written on every start: once archived it is a file, and the disk of staging is lost on each one. */
async function writeLog(id) {
  await run("UPDATE executions SET log_location = NULL WHERE id = ?", id);
  await run("DELETE FROM execution_logs WHERE execution_id = ?", id);
  appendLogEntries(id, ["Running 2 tests using 1 worker", ...strange, "1 failed, 1 passed"].map((text) => ({ stream: "stdout", text })));
  await flushAllLogs();
}
async function seed(workspace, id, name) {
  if (await one("SELECT id FROM executions WHERE id = ?", id)) return writeLog(id);
  const project = await registerCiProject(workspace, name);
  const test = "tests/cart.spec.ts:12";
  await saveProject(workspace, { ...project, testCatalog: { labels: [], selectors: [], testCount: 1, containers: [{ id: "cart", name: "cart", path: "tests/cart.spec.ts", tests: [{ id: test, name: "adds the total", path: "tests/cart.spec.ts", line: 12, labels: [] }] }] } });
  const now = new Date().toISOString(), message = strange.join("\n");
  await saveExecutionJob({
    id, planId: id, projectId: project.id, projectName: name, frameworks: ["playwright"], status: "FAILED", lifecycleStatus: "COMPLETED", trigger: "MANUAL", createdAt: now, startedAt: now, finishedAt: now, command: "TOKEN_MARKER=x npx playwright test", artifacts: [],
    result: { total: 2, passed: 1, failed: 1, skipped: 0, flaky: 0, source: "JUnit", failures: [{ testId: "t1", testName: "adds the total", suite: "cart", category: "ASSERTION", message }], tests: [
      { id: "t1", catalogTestId: test, name: "adds the total", suite: "cart", status: "FAILED", failureMessage: message, tags: [] },
      { id: "t2", name: "opens the cart", suite: "cart", status: "PASSED", tags: [] },
    ] },
  });
  await writeLog(id);
  console.log(`[staging] added ${id}, project ${project.id}`);
}
await seed(INITIAL_WORKSPACE, "staging-own-run", "staging black box");
const other = "other-space@staging.invalid";
const account = await findAccountByEmail(other) ?? await createAccount({ email: other, name: "Other space", workspace: newWorkspace(), role: "ADMIN", verified: true });
await seed(account.workspace, "staging-other-run", "staging other space");
await closeDatabase();
console.log("[staging] ready");
