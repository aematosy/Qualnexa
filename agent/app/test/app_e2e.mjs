/**
 * Opens the built app as a person would, without touching its window: it starts
 * the engine inside it, and leaves no process when it ends, also when it is
 * killed. The page has to load and speak to the app. What the window shows is checked by hand (agent/README.md).
 *
 *   node test/app_e2e.mjs <program>
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const program = resolve(process.argv[2] ?? "");
assert.ok(existsSync(program), "Usage: node test/app_e2e.mjs <program>");
const windows = process.platform === "win32";
const { version } = JSON.parse(readFileSync(new URL("../../engine.json", import.meta.url), "utf8"));

const processes = () => windows
  ? JSON.parse(execFileSync("powershell", ["-NoProfile", "-Command", "ConvertTo-Json @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine)"], { encoding: "utf8", maxBuffer: 1e8 })).map((p) => ({ id: p.ProcessId, parent: p.ParentProcessId, command: p.CommandLine ?? "" }))
  : execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 1e8 }).trim().split("\n").map((line) => { const [, id, parent, command] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line); return { id: Number(id), parent: Number(parent), command }; });
const engineOf = (app) => processes().find(({ parent, command }) => parent === app && /engine\.mjs"? ipc/.test(command));
const alive = (id) => processes().some((one) => one.id === id);
async function until(what, check, seconds = 40) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = check();
    if (value) return value;
  }
  assert.fail(what);
}

/** Its own settings: nothing of this computer is read or written. */
const home = mkdtempSync(join(tmpdir(), "qualnexa-app-"));
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data"), APPDATA: join(home, "roaming"), LOCALAPPDATA: join(home, "local"), QUALNEXA_AGENT_VAULT: "memory" };
let app;
try {
  for (const [how, end] of [
    ["closed", () => windows ? execFileSync("taskkill", ["/PID", String(app.pid)]) : process.platform === "darwin" ? execFileSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${app.pid}).terminate`]) : app.kill("SIGTERM")],
    ["killed", () => app.kill("SIGKILL")],
  ]) {
    app = spawn(program, [], { env, stdio: ["ignore", "inherit", "pipe"] });
    let said = "";
    app.stderr.on("data", (text) => { said += text; });
    const ended = new Promise((done) => app.once("exit", (code, signal) => done(code ?? signal)));
    const engine = await until("the engine did not start", () => engineOf(app.pid));
    // One that stays blank never says it.
    await until(`the page of the window was not loaded: ${said}`, () => said.includes("Window ready."));
    await sleep(2_000);
    assert.equal(app.exitCode, null, "the app ended by itself");
    assert.ok(alive(engine.id), "the engine ended by itself");
    end();
    const code = await Promise.race([ended, sleep(15_000).then(() => "still open")]);
    assert.notEqual(code, "still open", `the app was ${how} and did not end`);
    await until(`the engine stayed after the app was ${how}`, () => !alive(engine.id), 10);
    console.log(`OK  engine ${version} started; the app was ${how} (${code}) and no process stays`);
  }
  console.log("TESTED: the app opens and ends");
} finally {
  if (app.exitCode === null && app.signalCode === null) app.kill("SIGKILL");
  await sleep(500);
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
