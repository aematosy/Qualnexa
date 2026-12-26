/**
 * Qualnexa on a computer without the tools of its projects. Used by
 * .github/workflows/platforms.yml on Windows and Linux.
 *
 *   node e2e/platform_e2e.mjs
 *
 * It starts a backend with an empty database and a PATH with only what the
 * system brings, runs four kinds of project, and connects this computer as a
 * runner that starts with the session (which it removes at the end). Meant for
 * disposable machines: it replaces a runner already installed.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.CI) throw new Error("This installs a runner: it only works in a CI machine.");

const windows = process.platform === "win32";
const repository = dirname(dirname(fileURLToPath(import.meta.url)));
const backend = join(repository, "backend");
// With a space and an accent, as many real folders.
const base = join(mkdtempSync(join(tmpdir(), "qualnexa-")), "Mis pruebas ñ");
const PORT = 18097;
const URL_BASE = `http://127.0.0.1:${PORT}`;
const failures = [];

function check(name, condition, detail = "") {
  console.log(`  ${condition ? "OK " : "BAD"} ${name}${condition ? "" : `  -> ${String(detail).slice(0, 1500)}`}`);
  if (!condition) failures.push(name);
  return Boolean(condition);
}
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function until(what, seconds, condition) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    const value = await condition();
    if (value) return value;
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// ---- Projects -------------------------------------------------------------------

function write(project, files) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, project, name)), { recursive: true });
    writeFileSync(join(base, project, name), content);
  }
}
const KARATE = {
  "src/test/java/demo/DemoTest.java": "package demo;\nimport com.intuit.karate.junit5.Karate;\nclass DemoTest { @Karate.Test Karate all() { return Karate.run().relativeTo(getClass()); } }\n",
  "src/test/java/demo/sums.feature": "Feature: sums\n\n  @smoke\n  Scenario: adds\n    * def a = 1 + 1\n    * match a == 2\n    * print 'JAVA', java.lang.System.getProperty('java.version')\n",
};
mkdirSync(base, { recursive: true });
for (const name of ["pytest-demo", "playwright-demo"]) {
  cpSync(join(repository, "examples", name), join(base, name), { recursive: true, filter: (path) => !["node_modules", ".venv"].includes(basename(path)) });
}
cpSync(join(base, "pytest-demo"), join(base, "shared-pytest"), { recursive: true });
write("karate-maven", { ...KARATE, "pom.xml": `<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>demo</groupId><artifactId>demo</artifactId><version>1</version>
<properties><maven.compiler.release>17</maven.compiler.release><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties>
<dependencies><dependency><groupId>io.karatelabs</groupId><artifactId>karate-junit5</artifactId><version>1.5.1</version><scope>test</scope></dependency></dependencies>
<build><testResources><testResource><directory>src/test/java</directory><excludes><exclude>**/*.java</exclude></excludes></testResource></testResources><plugins><plugin><artifactId>maven-surefire-plugin</artifactId><version>3.5.2</version></plugin></plugins></build></project>
` });
write("karate-gradle", { ...KARATE, "settings.gradle": "rootProject.name = 'demo'\n", "build.gradle": `plugins { id 'java' }
java { toolchain { languageVersion = JavaLanguageVersion.of(21) } }
repositories { mavenCentral() }
dependencies { testImplementation 'io.karatelabs:karate-junit5:1.5.1' }
sourceSets { test { resources { srcDir file('src/test/java'); exclude '**/*.java' } } }
test { useJUnitPlatform(); testLogging.showStandardStreams = true }
` });

// ---- A backend that finds no tools ------------------------------------------------

const KEPT = ["HOME", "USER", "LANG", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "USERNAME", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS"];
const root = process.env.SystemRoot ?? "";
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => KEPT.some((kept) => kept.toLowerCase() === name.toLowerCase()))),
  PATH: windows ? [join(root, "System32"), root, join(root, "System32", "Wbem"), join(root, "System32", "WindowsPowerShell", "v1.0")].join(";") : "/usr/bin:/bin",
  QUALNEXA_TOOLS_DIR: join(base, "tools"), QUALNEXA_DATA_DIR: join(base, "data"), QUALNEXA_RUNNER_DIR: join(base, "runner"),
};
for (const tool of ["java", "mvn", "gradle", "node", "npm", "pytest"]) {
  check(`${tool} is not in the PATH`, spawnSync(windows ? "where.exe" : "which", [tool], { env }).status !== 0);
}

let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: backend, env: { ...env, PORT: String(PORT), HOST: "127.0.0.1", FRONTEND_URL: URL_BASE } });
for (const stream of [server.stdout, server.stderr]) stream.on("data", (chunk) => { output += chunk; });

let cookie = "";
async function call(method, path, body) {
  const response = await fetch(URL_BASE + path, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const set = response.headers.getSetCookie().find((value) => value.startsWith("qnx_session="));
  if (set) cookie = set.split(";")[0];
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : undefined;
}

async function signIn() {
  const email = "platform@qualnexa.test";
  await call("POST", "/api/auth/register", { name: "Platform", email, password: `Qn1!${randomBytes(12).toString("hex")}` });
  const mail = (await call("GET", "/api/auth/dev-mailbox")).find((item) => item.text.includes("/#/auth/verify?token="));
  const token = decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)[1]);
  await call("POST", "/api/auth/verify-email", { token });
}

async function run(projectId, name, expected) {
  const started = Date.now();
  const plan = await call("POST", "/api/executions/plan", { projectId, selection: { type: "ALL" } });
  const { id } = await call("POST", "/api/executions/jobs", { planId: plan.id });
  let preparing = false;
  const job = await until(`${name} to finish`, 600, async () => {
    const current = await call("GET", `/api/executions/jobs/${id}`);
    preparing ||= current.status === "RUNNING" && !current.command;
    return ["QUEUED", "RUNNING"].includes(current.status) ? undefined : current;
  });
  const lines = (await call("GET", `/api/executions/jobs/${id}/logs?after=0&limit=5000`)).entries;
  const text = lines.map((line) => line.text).join("\n");
  const good = check(`${name}: ${expected.status}, ${expected.passed} of ${expected.total} passed (${Math.round((Date.now() - started) / 1000)} s)`,
    job.status === expected.status && job.result?.passed === expected.passed && job.result?.total === expected.total,
    `${job.status} ${job.result?.passed}/${job.result?.total} ${job.error ?? ""}`);
  if (expected.log) check(`${name}: ${expected.log}`, expected.log.test(text), "not in the log");
  for (const line of lines.filter((item) => item.stream === "system")) console.log(`       ${line.text.slice(0, 220)}`);
  if (!good) console.log(lines.slice(-60).map((line) => `       | ${line.text.slice(0, 300)}`).join("\n"));
  return { preparing, text };
}

const PYTEST = { status: "FAILED", passed: 5, total: 7 };

try {
  await until("the backend", 90, () => fetch(`${URL_BASE}/api/auth/providers`).then((answer) => answer.ok, () => false));
  await signIn();

  console.log("\nProjects of this computer");
  const expected = {
    "pytest-demo": PYTEST,
    "playwright-demo": { status: "FAILED", passed: 4, total: 5 },
    "karate-maven": { status: "PASSED", passed: 1, total: 1, log: /JAVA 17\./ },
    "karate-gradle": { status: "PASSED", passed: 1, total: 1, log: /JAVA 21\./ },
  };
  const ids = {};
  for (const name of Object.keys(expected)) {
    ids[name] = (await call("POST", "/api/projects/inspect", { name, sourceType: "LOCAL_PATH", location: join(base, name) })).id;
  }
  const first = await Promise.all(Object.entries(expected).map(([name, result]) => run(ids[name], name, result)));
  check("the page is told that the tools are being prepared", first.some((item) => item.preparing));
  check("the second run downloads nothing", !/Downloading|Preparing: uv/.test((await run(ids["pytest-demo"], "pytest-demo again", PYTEST)).text));
  console.log(`  Tools: ${readdirSync(env.QUALNEXA_TOOLS_DIR).join(", ")}`);

  console.log("\nThis computer, connected and started with the session");
  const runner = (...args) => {
    const done = spawnSync(process.execPath, ["--import", "tsx", "src/runner/main.ts", ...args], { cwd: backend, env, encoding: "utf8" });
    console.log(`  runner ${args[0]}: ${(done.stdout + done.stderr).trim().replaceAll("\n", "\n    ")}`);
    return done;
  };
  const { code } = await call("POST", "/api/runners/codes");
  check("setup ends well", runner("setup", URL_BASE, code, join(base, "shared-pytest")).status === 0);
  try {
    const shared = await until("the computer to connect", 90, async () => (await call("GET", "/api/runners")).find((item) => item.online && item.projects.length > 0)).catch((error) => {
      const log = join(env.QUALNEXA_RUNNER_DIR, "runner.log");
      console.log(existsSync(log) ? readFileSync(log, "utf8").slice(-3000) : "  It wrote no log.");
      throw error;
    });
    check("it says that it works and starts with the computer", /Working now: yes[\s\S]*Starts with the computer: yes/.test(runner("status").stdout));
    await run(shared.projects[0].id, "shared-pytest, on the connected computer", PYTEST);
  } finally {
    runner("uninstall");
  }
  await until("the runner to stop", 40, async () => !(await call("GET", "/api/runners")).some((item) => item.online)).then(() => check("uninstall stops it", true), () => check("uninstall stops it", false, runner("status").stdout));
} catch (error) {
  check("the test reaches the end", false, `${error.stack}\n${output.slice(-3000)}`);
} finally {
  server.kill();
}

console.log(failures.length === 0 ? "\nAll good" : `\n${failures.length} failed: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
