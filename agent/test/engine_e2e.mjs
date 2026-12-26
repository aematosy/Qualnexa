/**
 * Runs the same projects with the packaged engine and with the runner of
 * today, on this computer and without Node.js in the PATH, and compares what
 * both tell Qualnexa: the tests they find, the output, the result and the files.
 *
 *   node agent/test/engine_e2e.mjs <folder of the package> [projects…]
 *
 * SERENITY_PROJECT: a copy of that project is also run, only its login feature.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { createProject, EXPECTED } from "../../e2e/demo-projects.mjs";

const windows = process.platform === "win32";
const backend = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), "backend");
const packaged = resolve(process.argv[2] ?? "");
const serenity = process.env.SERENITY_PROJECT;
const chosen = process.argv.slice(3);
const names = chosen.length > 0 ? chosen : [...Object.keys(EXPECTED), ...(serenity ? ["serenity"] : [])];
/** One that lasts, to cancel it. It leaves written which process it is. */
if (names.includes("pytest-demo")) names.push("slow");
const SLOW = "import os, time\n\ndef test_slow():\n    open('pid', 'w').write(str(os.getpid()))\n    time.sleep(120)\n";
const TOKEN = "qnr_token-of-this-check-0123456789";
const LIMIT_MS = 12 * 60_000;

// Real, as the runner will see it, and with a space and an accent as many folders. Gradle on Windows accepts no accent.
const base = join(realpathSync(mkdtempSync(join(tmpdir(), "qnx-engine-"))), names.includes("karate-gradle") && windows ? "Mis pruebas" : "Mis pruebas ñ");
mkdirSync(base, { recursive: true });

const failures = [];
function check(name, condition, detail = "") {
  console.log(`  ${condition ? "OK " : "BAD"} ${name}${condition ? "" : `  -> ${String(detail).slice(0, 2500)}`}`);
  if (!condition) failures.push(name);
}

// ---- A computer without tools ------------------------------------------------------

const KEPT = ["HOME", "USER", "LANG", "DISPLAY", "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP", "TMPDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "USERNAME", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS"];
const root = process.env.SystemRoot ?? "";
const PATH = windows ? [join(root, "System32"), root, join(root, "System32", "Wbem"), join(root, "System32", "WindowsPowerShell", "v1.0")].join(";") : "/usr/bin:/bin:/usr/sbin:/sbin";
const clean = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => KEPT.some((kept) => kept.toLowerCase() === name.toLowerCase()))), PATH, QUALNEXA_TOOLS_DIR: join(base, "tools"), GRADLE_USER_HOME: join(base, "gradle") };
for (const tool of ["node", "npm", "npx"]) check(`${tool} is not in the PATH`, spawnSync(windows ? "where.exe" : "which", [tool], { env: clean }).status !== 0);

// ---- The two programs --------------------------------------------------------------

const launcher = join(packaged, windows ? "qualnexa-engine.cmd" : "qualnexa-engine");
const run = (args, env, folder) => windows
  ? spawn(clean.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `""${launcher}" ${args.join(" ")}"`], { cwd: folder, env, windowsVerbatimArguments: true })
  : spawn(launcher, args, { cwd: folder, env });
const PROGRAMS = {
  packaged: (env, folder) => run(["start"], env, folder),
  current: (env, folder) => spawn(process.execPath, ["--import", "tsx", "src/runner/main.ts", "start"], { cwd: backend, env }),
};

/** What Qualnexa answers to a computer: gives the tasks one by one and keeps everything it is told. */
async function qualnexa(tasksOf) {
  const seen = { tokens: new Set(), projects: undefined, runs: [] };
  let tasks;
  let current;
  let finish;
  const finished = new Promise((resolve) => { finish = resolve; });

  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const path = request.url.replace("/api/runner/v1", "");
    let answer = { ok: true, accepted: true };
    seen.tokens.add(request.headers.authorization);

    if (path === "/projects") {
      seen.projects = JSON.parse(body).projects;
    } else if (path === "/next") {
      tasks ??= tasksOf(seen.projects);
      const next = tasks.shift();
      if (next) {
        const { title, cancel, ...task } = next;
        current = { title, cancel, lines: [], task: { executionId: `run-${seen.runs.length}`, ...task } };
        seen.runs.push(current);
        answer = { task: current.task };
      } else {
        finish();
        await new Promise((resolve) => { setTimeout(resolve, 2_000); });
        answer = { task: null };
      }
    } else if (path.endsWith("/events")) {
      const { entries, started } = JSON.parse(body);
      current.lines.push(...entries);
      if (started?.command) current.command = started.command;
      answer = { stop: Boolean(current.cancel && existsSync(join(base, "work", "slow", "pid"))) };
    } else if (path.endsWith("/result")) {
      const form = await new Response(body, { headers: { "content-type": request.headers["content-type"] } }).formData();
      current.report = JSON.parse(form.get("report"));
      current.files = form.getAll("file").map((file) => ({ name: file.name, size: file.size }));
    }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(answer));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return { seen, finished, address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const find = (project, pattern) => project.testCatalog.containers.find((container) => pattern.test(container.id));

function tasksOf(projects) {
  const tasks = [];
  for (const project of projects) {
    if (project.id === "slow") {
      tasks.push({ title: "a run that is cancelled", projectId: project.id, selection: { type: "ALL" }, cancel: true });
      continue;
    }
    if (project.id === "serenity") {
      // The rest of its features act on a shop of other people.
      tasks.push({ title: "serenity, its login feature", projectId: project.id, selection: { type: "CONTAINER", containerId: find(project, /login/i).id }, environment: "ci" });
      continue;
    }
    const [file] = project.testCatalog.containers;
    tasks.push({ title: `${project.id}, all`, projectId: project.id, selection: { type: "ALL" } });
    tasks.push({ title: `${project.id}, one test`, projectId: project.id, selection: { type: "TESTS", testIds: [file.tests[0].id] } });
  }
  const [{ id }] = projects;
  tasks.push(
    { title: "a project that is not shared", projectId: "../../other", selection: { type: "ALL" } },
    { title: "a test outside of the project", projectId: id, selection: { type: "TESTS", testIds: ["../../../etc/passwd"] } },
    { title: "an environment written as an option", projectId: id, selection: { type: "ALL" }, environment: "--collect-only; echo hacked" },
  );
  return tasks;
}

function isAlive(pid) {
  try { return process.kill(pid, 0); } catch { return false; }
}

async function use(program) {
  // The same address for both: what they write about folders is then comparable.
  const work = join(base, "work");
  rmSync(work, { recursive: true, force: true });
  const data = join(base, `data-${program}`);
  const projects = names.map((name) => {
    const path = join(work, name);
    if (name === "serenity") cpSync(serenity, path, { recursive: true, filter: (from) => !["target", ".git"].includes(basename(from)) });
    else if (name === "slow") { mkdirSync(path, { recursive: true }); writeFileSync(join(path, "test_slow.py"), SLOW); writeFileSync(join(path, "pytest.ini"), "[pytest]\n"); writeFileSync(join(path, "requirements.txt"), "pytest==8.4.2\n"); }
    else createProject(name, path);
    return { id: name, name, path };
  });

  const cloud = await qualnexa(tasksOf);
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "config.json"), JSON.stringify({ server: cloud.address, token: TOKEN, folders: projects, roots: [] }));

  const child = PROGRAMS[program]({ ...clean, QUALNEXA_RUNNER_DIR: data }, work);
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
  const exit = new Promise((resolve) => { child.once("exit", (code) => resolve(code)); });
  const limit = AbortSignal.timeout(LIMIT_MS);
  const started = Date.now();
  await Promise.race([cloud.finished, exit, new Promise((resolve) => { limit.addEventListener("abort", resolve); })]);

  // How every system is asked to stop: Windows has no signal for it.
  writeFileSync(join(data, "stop"), "");
  const code = await Promise.race([exit, new Promise((resolve) => { setTimeout(() => resolve("it did not stop"), 20_000).unref(); })]);
  cloud.close();
  child.kill();
  const pidFile = join(work, "slow", "pid");
  const left = existsSync(pidFile) && isAlive(Number(readFileSync(pidFile, "utf8")));
  console.log(`\n${program}: ${cloud.seen.runs.length} runs in ${Math.round((Date.now() - started) / 1000)} s, exit ${code}`);
  return { ...cloud.seen, output, code, left, state: stateOf(data) };
}

const list = (...parts) => existsSync(join(...parts)) ? readdirSync(join(...parts)) : [];
/** What an engine leaves of its runs in this computer. */
const stateOf = (data) => ({ database: list(data, "data").filter((name) => name.startsWith("postgres")), ...Object.fromEntries(["work", "artifacts", "reports"].map((name) => [name, list(data, "data", name)])) });

async function waitFor(condition, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((resolve) => { setTimeout(resolve, 100); })) if (condition()) return true;
  return false;
}

/** Commands of this check that are still running, whoever started them. */
function stillRunning() {
  const { stdout } = windows
    ? spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID } | ForEach-Object { $_.CommandLine }"], { encoding: "utf8" })
    : spawnSync("ps", ["-axww", "-o", "command="], { encoding: "utf8" });
  return stdout.split("\n").filter((line) => line.includes(basename(dirname(base))));
}
/** The same with Gradle, which runs the tests in processes that are not of its command. */
async function crashWithGradle() {
  const data = join(base, "data-packaged");
  const path = join(base, "work", "slow-gradle");
  createProject("karate-gradle", path);
  const feature = join(path, "src", "test", "java", "demo", "sums.feature");
  writeFileSync(feature, `${readFileSync(feature, "utf8")}\n  Scenario: lasts\n    * java.lang.Thread.sleep(120000)\n`);
  const cloud = await qualnexa(() => [{ title: "killed", executionId: "killed-gradle", projectId: "slow-gradle", selection: { type: "ALL" } }]);
  writeFileSync(join(data, "config.json"), JSON.stringify({ server: cloud.address, token: TOKEN, folders: [{ id: "slow-gradle", name: "slow-gradle", path }], roots: [] }));
  const child = PROGRAMS.packaged({ ...clean, QUALNEXA_RUNNER_DIR: data }, join(base, "work"));
  for (const stream of [child.stdout, child.stderr]) stream.resume();
  const exit = new Promise((resolve) => { child.once("exit", resolve); });
  const testing = () => stillRunning().some((line) => /GradleWorkerMain/.test(line));
  let seen = false;
  for (const end = Date.now() + 180_000; Date.now() < end && !(seen = testing()); await new Promise((resolve) => { setTimeout(resolve, 500); }));
  check("Gradle is running the tests when the engine is killed", seen && !cloud.seen.runs[0].report);
  process.kill(Number(readFileSync(join(data, "runner.pid"), "utf8")), "SIGKILL");
  await exit;
  cloud.close();
  check("Gradle and its tests stop with it", await waitFor(() => stillRunning().length === 0, 30), stillRunning().join("\n"));
}

/** The engine dies in the middle of a run, without time for anything, and starts again. */
async function crash() {
  const data = join(base, "data-packaged");
  const work = join(base, "work");
  const pidFile = join(work, "slow", "pid");
  const config = JSON.parse(readFileSync(join(data, "config.json"), "utf8"));
  const slow = { title: "killed", executionId: "killed", projectId: "slow", selection: { type: "ALL" } };
  const begin = async (tasks) => {
    const cloud = await qualnexa(tasks);
    writeFileSync(join(data, "config.json"), JSON.stringify({ ...config, server: cloud.address }));
    const child = PROGRAMS.packaged({ ...clean, QUALNEXA_RUNNER_DIR: data }, work);
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
    return { cloud, output: () => output, exit: new Promise((resolve) => { child.once("exit", resolve); }) };
  };

  rmSync(pidFile, { force: true });
  const first = await begin(() => [slow]);
  const started = await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, "utf8"), 120);
  check("it is running when it is killed", started, first.output());
  if (!started) return;
  const pid = readFileSync(pidFile, "utf8");
  process.kill(Number(readFileSync(join(data, "runner.pid"), "utf8")), "SIGKILL");
  await first.exit;
  check("its tests stop with it", await waitFor(() => !isAlive(Number(pid)), 15));
  check("it told no result", !first.cloud.seen.runs[0].report);
  check("no database stays in the disk", !existsSync(join(data, "data", "postgres")));
  first.cloud.close();

  // Qualnexa may not know that it had begun, and give it again.
  const nextOne = (projects) => ({ title: "the next one", executionId: "next", projectId: "pytest-demo", selection: { type: "TESTS", testIds: [projects.find(({ id }) => id === "pytest-demo").testCatalog.containers[0].tests[0].id] } });
  const second = await begin((projects) => [slow, nextOne(projects), nextOne(projects)]);
  await Promise.race([second.cloud.finished, second.exit, new Promise((resolve) => { setTimeout(resolve, 120_000).unref(); })]);
  writeFileSync(join(data, "stop"), "");
  const code = await Promise.race([second.exit, new Promise((resolve) => { setTimeout(() => resolve("it did not stop"), 20_000).unref(); })]);
  second.cloud.close();
  const [again, next, repeated] = second.cloud.seen.runs;
  check("the same run is not repeated: it ends as an error", again?.report?.status === "ERROR" && /not repeated/.test(again.report.error) && readFileSync(pidFile, "utf8") === pid, JSON.stringify(again?.report) + second.output());
  check("the next one works", next?.report?.status === "PASSED" && code === 0, JSON.stringify(next?.report) + second.output());
  check("one that ended is not repeated either", repeated?.report?.status === "ERROR" && !repeated.command, JSON.stringify(repeated?.report));
  const state = stateOf(data);
  check("only the interrupted run stays, for diagnosis", isDeepStrictEqual(state, { database: [], work: ["killed"], artifacts: [], reports: [] }), JSON.stringify(state));
}

// ---- What has to be equal -------------------------------------------------------------

/** Without what changes from one run to the next: times, sizes and temporary names. */
const steady = (text) => text
  .replaceAll("\\", "/").replaceAll(base.replaceAll("\\", "/"), "<base>")
  .replace(/data-(packaged|current)/g, "<data>")
  .replace(/_\d{6}_\d{4}\.zip/g, "_<moment>.zip")
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>")
  .replace(/\u001b\[[0-9;]*m/g, "");

function comparable({ report, files, command }) {
  const { status, exitCode, error, result } = report;
  const tests = result?.suites?.flatMap((suite) => suite.tests ?? suite.testCases ?? []) ?? result?.tests ?? [];
  return {
    status, exitCode, error: error && steady(error), command: command && steady(command),
    counts: result && Object.fromEntries(Object.entries(result).filter(([name, value]) => typeof value === "number" && !/duration/i.test(name))),
    tests: tests.map(({ name, status: outcome, catalogTestId }) => ({ name, status: outcome, catalogTestId })),
    files: files.map(({ name }) => steady(name)).sort(),
  };
}
const catalog = (projects) => projects.map(({ inspectedAt: _moment, ...project }) => project);

const version = await new Promise((resolve) => {
  const child = run(["version"], { ...clean, NODE_OPTIONS: "--require ./not-here.js" }, base);
  let text = "";
  child.stdout.on("data", (chunk) => { text += chunk; });
  child.stderr.on("data", (chunk) => { text += chunk; });
  child.once("close", () => resolve(text));
});
let about = {};
try { about = JSON.parse(version); } catch { /* The check below tells it. */ }
check("it says what it is, whatever NODE_OPTIONS a project needs", about.version && about.running?.node === about.node && about.running.arch === about.arch && about.running.os === process.platform, version);
console.log(`  Engine ${about.version}, ${about.os} ${about.arch}, Node.js ${about.node}; this check runs on ${process.platform} ${process.arch}`);

console.log("\nThe package");
const inside = readdirSync(packaged, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => relative(packaged, join(entry.parentPath, entry.name)).replaceAll("\\", "/")).filter((name) => name !== "version.json").sort();
check("it has the files it says, and no other", isDeepStrictEqual(inside, Object.keys(about.files ?? {}).sort()), inside.join(", "));
check("each one is as it was built", inside.every((name) => createHash("sha256").update(readFileSync(join(packaged, name))).digest("hex") === about.files?.[name]));
const engine = readFileSync(join(packaged, "engine", "engine.mjs"), "utf8");
check("the engine has no credential nor folder of who built it", !/\b(?:(?:qnx|qnr)_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}|sk-ant-\w|re_[A-Za-z0-9]{8}_\w|gh[pousr]_\w{30}|github_pat_\w|AKIA[0-9A-Z]{16})|-----BEGIN [A-Z ]*PRIVATE KEY-----\n|postgres(ql)?:\/\/[^\s"'`$]+:[^\s"'`$]+@/.test(engine) && !engine.includes(homedir()));

check("it has no window to choose folders", !/osascript|IFileOpenDialog|zenity|kdialog/.test(engine));

const own = await use("packaged");
const today = await use("current");

console.log("\nEach run");
check("both find the same projects and tests", isDeepStrictEqual(catalog(own.projects), catalog(today.projects)), JSON.stringify(own.projects).slice(0, 800));
check("both did every run", own.runs.length === today.runs.length && own.runs.every(({ report }) => report), own.output.slice(-2500));

for (const [index, mine] of own.runs.entries()) {
  const other = today.runs[index];
  if (!mine.report || !other?.report) { check(mine.title, false, "it has no result"); continue; }
  const [a, b] = [comparable(mine), comparable(other)];
  const { status, result } = mine.report;
  const streams = Object.groupBy(mine.lines, ({ stream }) => stream);
  console.log(`  ${mine.title}: ${status}${result ? ` ${result.passed}/${result.total}` : ""}, exit ${mine.report.exitCode ?? "-"}, lines ${Object.entries(streams).map(([name, lines]) => `${name} ${lines.length}`).join(", ") || "none"}, files ${mine.files.length}`);
  check(`${mine.title}: the same with both`, isDeepStrictEqual(a, b), `\n${JSON.stringify(a)}\n${JSON.stringify(b)}\n${mine.lines.slice(-25).map(({ text }) => text).join("\n")}`);

  if (!mine.command && !mine.cancel) {
    check(`${mine.title}: refused, nothing was run`, status === "ERROR" && !mine.report.command, JSON.stringify(mine.report));
  } else if (mine.cancel) {
    check(`${mine.title}: ends as cancelled and leaves no process`, status === "CANCELLED" && !own.left, JSON.stringify(mine.report));
  } else {
    const expected = EXPECTED[mine.task.projectId];
    if (mine.title.endsWith(", all")) check(`${mine.title}: the known result`, status === expected.status && result?.passed === expected.passed && result?.total === expected.total, `${JSON.stringify(result ?? mine.report)}\n${mine.lines.slice(-30).map(({ text }) => text).join("\n")}`);
    if (mine.title.endsWith(", one test")) check(`${mine.title}: only that one`, status === "PASSED" && result?.total === 1, `${JSON.stringify(result ?? mine.report)}\n${mine.lines.slice(-30).map(({ text }) => text).join("\n")}`);
    check(`${mine.title}: its output${mine.task.projectId === "pytest-demo" ? "" : " and its report"} arrive`, (streams.stdout?.length ?? 0) > 0 && (mine.task.projectId === "pytest-demo" || mine.files.length > 0));
    check(`${mine.title}: the project does not use the Node.js of Qualnexa`, !mine.lines.some(({ text }) => text.includes(packaged)) && !mine.command.includes(packaged));
  }
}

console.log("\nTemporary state");
check("nothing of the finished runs stays in the computer", Object.values(own.state).every((names) => names.length === 0), JSON.stringify(own.state));
if (names.includes("slow")) await crash();
if (names.includes("karate-gradle")) await crashWithGradle();

console.log("\nSafety");
check("the token never appears in what it writes", ![own.output, ...own.runs.map(({ lines, report }) => JSON.stringify([lines, report]))].some((text) => text.includes(TOKEN)));
check("it only speaks with its own token", isDeepStrictEqual([...own.tokens], [`Bearer ${TOKEN}`]));
check("it stops when it is asked to", own.code === 0, own.code);

check("no process of it stays", await waitFor(() => stillRunning().length === 0, 20), stillRunning().join("\n"));

console.log(failures.length === 0 ? "\nTESTED: all good" : `\n${failures.length} failed: ${failures.join("; ")}\n\n${own.output.slice(-3000)}`);
if (failures.length === 0) rmSync(dirname(base), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(failures.length === 0 ? 0 : 1);
