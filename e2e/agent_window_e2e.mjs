/**
 * The window of Qualnexa Agent, used as a person would, against a published
 * Qualnexa: Connect, Allow, an engine that dies, Retry, close, open, Disconnect.
 * Only Linux: WebDriver cannot use the window of an app on macOS.
 *
 *   dbus-run-session, with gnome-keyring, xvfb, openbox, wmctrl, webkit2gtk-driver and tauri-driver
 *   node e2e/agent_window_e2e.mjs <program>
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Person, Published, stop, until } from "./published.mjs";

const application = resolve(process.argv[2] ?? "");
assert.ok(existsSync(application), "Usage: node e2e/agent_window_e2e.mjs <program>");
const base = mkdtempSync(join(tmpdir(), "qualnexa-window-"));
const opened = join(base, "opened.txt");
const ok = (text) => console.log(`OK  ${text}`);

// The browser of this computer: it only notes the address.
mkdirSync(join(base, "bin"));
writeFileSync(join(base, "bin", "xdg-open"), `#!/bin/sh\nprintf '%s\\n' "$1" >> '${opened}'\n`, { mode: 0o755 });

const DRIVER = "http://127.0.0.1:4444";
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
async function drive(method, path, body) {
  const answer = await fetch(DRIVER + path, { method, ...(body && { body: JSON.stringify(body) }) });
  const { value } = await answer.json();
  if (!answer.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}

let published, driver, windows, session, agentEnv;
const openApp = async () => { session = (await drive("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application } } } })).sessionId; };
const text = () => drive("POST", `/session/${session}/execute/sync`, { script: "return document.body.innerText", args: [] });
const shows = (what, seconds) => { let last = ""; return until(() => `the window to show ${what}: ${last}`, async () => { last = await text(); return what.test(last); }, seconds); };
async function press(id) {
  const element = await drive("POST", `/session/${session}/element`, { using: "css selector", value: `#${id}` });
  await drive("POST", `/session/${session}/element/${element[ELEMENT]}/click`, {});
}
const app = () => { try { return execFileSync("pgrep", ["-f", `^${application}`], { encoding: "utf8" }).trim(); } catch { return ""; } };
const visible = () => { try { return execFileSync("wmctrl", ["-l"], { encoding: "utf8" }).includes("Qualnexa Agent"); } catch { return false; } };
/** Opening it again only shows the window of the one that is open. */
const openAgain = async () => {
  spawn(application, [], { stdio: "ignore", env: agentEnv });
  await until("the window to show", visible, 10);
};
/** Quit, or its close button while it is not connected: it has to end by itself, before the driver ends it. */
const closeApp = async (how) => {
  if (how === "quit") await press("quit").catch(() => undefined); // It may end before it answers.
  else execFileSync("wmctrl", ["-c", "Qualnexa Agent"]);
  await until("the app to end", () => !app(), 15);
  await drive("DELETE", `/session/${session}`).catch(() => undefined);
  session = undefined;
};
const engine = () => { try { return Number(execFileSync("pgrep", ["-f", "engine\\.mjs ipc"], { encoding: "utf8" }).trim().split("\n")[0]); } catch { return 0; } };

try {
  published = new Published(base, 18197);
  await published.start();
  const admin = await new Person(published).register("admin@qualnexa.test");
  const computer = async () => (await admin.ask("GET", "/api/runners?revoked=true")).body[0];
  const is = (status, engineStatus, seconds) => { let last; return until(() => `the web to show ${status} ${engineStatus}: ${JSON.stringify(last)}`, async () => { last = await computer(); return last?.status === status && last.engine === engineStatus; }, seconds); };

  agentEnv = { ...process.env, PATH: `${join(base, "bin")}:${process.env.PATH}`, QUALNEXA_URL: published.url, XDG_CONFIG_HOME: join(base, "config"), XDG_DATA_HOME: join(base, "share") };
  driver = spawn("tauri-driver", [], { stdio: "inherit", env: agentEnv });
  await until("tauri-driver", () => fetch(`${DRIVER}/status`).then(() => true, () => false));

  windows = spawn("openbox", [], { stdio: "ignore" });
  await openApp();
  await shows(/Not connected[\s\S]*Ready/);
  await press("connect");
  await shows(/Press Allow in your browser/);
  const address = await until("the browser", () => existsSync(opened) && readFileSync(opened, "utf8").trim());
  assert.match(address, new RegExp(`^${published.url}/#/pair/[\\w-]{32}$`));
  assert.equal((await admin.ask("POST", `/api/runners/pairings/${address.split("/").at(-1)}/allow`)).code, 200);
  await shows(/Connected to 127\.0\.0\.1/);
  await is("ONLINE", "READY");
  const { id, engineVersion } = await computer();
  assert.ok(engineVersion);
  ok(`Connect, browser, Allow: connected, and the web shows it online with engine ${engineVersion} ready`);

  await until("the window to close by itself", () => !visible(), 10);
  await is("ONLINE", "READY");
  await until("it to choose folders", async () => (await computer()).choosesFolders);
  await openAgain();
  execFileSync("wmctrl", ["-c", "Qualnexa Agent"]);
  await until("the window to close", () => !visible(), 10);
  assert.ok(app());
  await is("ONLINE", "READY");
  await openAgain();
  ok("after Allow the window closes by itself, and it goes on in the background; opening it again shows it");

  const before = engine();
  process.kill(before, "SIGKILL");
  await is("ONLINE", "ERROR", 10);
  await shows(/Not running/);
  await press("retry");
  await is("ONLINE", "READY");
  assert.notEqual(engine(), before);
  ok("the engine was killed: Error on the web with the computer online; Retry: ready");

  await closeApp("quit");
  await is("OFFLINE", undefined, 10);
  await until("the engine to end", () => engine() === 0, 10);
  await openApp();
  await shows(/Connected to 127\.0\.0\.1/);
  await is("ONLINE", "READY");
  assert.equal((await computer()).id, id);
  assert.equal(readFileSync(opened, "utf8").trim(), address, "the browser was not opened again");
  ok("Quit: offline; opened: online, without Allow");

  assert.equal((await admin.ask("DELETE", `/api/runners/${id}`)).code, 200);
  await shows(/Disconnected from Qualnexa[\s\S]*Connect to Qualnexa/);
  await closeApp();
  await openApp();
  await shows(/Not connected/);
  assert.equal((await computer()).status, "REVOKED");
  ok("disconnected on the web: the Agent offers Connect again, also after opening it again");
  console.log("TESTED: the window of the Agent and a published Qualnexa");
} catch (error) {
  console.error(published?.log.slice(-3000));
  throw error;
} finally {
  if (session) await drive("DELETE", `/session/${session}`).catch(() => undefined);
  await stop(driver);
  await stop(windows);
  await published?.end();
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
