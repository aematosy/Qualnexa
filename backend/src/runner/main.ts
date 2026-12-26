import { existsSync, mkdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join, resolve } from "node:path";

import { acceptAnyRoot } from "../config/allowed-roots.js";
import { createExecutionService, createInspectionService } from "../composition.js";
import { flushAllLogs } from "../core/execution/execution-log-store.js";
import { pendingExecutionWrites, recoverInterruptedExecutions } from "../core/execution/execution-store.js";
import { closeDatabase, openDatabase } from "../infrastructure/persistence/database.js";
import { install, isInstalled, uninstall } from "./autostart.js";
import { RefusedError, RunnerClient } from "./client.js";
import { readConfig, runnerDirectory, serverAddress, withFolder, withRoot, writeConfig } from "./config.js";
import { ProjectFinder } from "./find-projects.js";
import { messageOf, RunnerWorker } from "./worker.js";

const HELP = `Runs the tests of this computer from a published Qualnexa.

  npm run runner -- setup <address> <code> <folder>   Connect, share a folder and start with the computer
  npm run runner -- connect <address> <code> <folder> The same without starting: for \`start\`
  npm run runner -- add <folder>                      Share a project, or a folder with several to choose in Qualnexa
  npm run runner -- remove <folder>                   Stop sharing a folder
  npm run runner -- status                            See how it is
  npm run runner -- start                             Run it here, in this window
  npm run runner -- uninstall                         Stop it and do not start with the computer

The address and the code are in Qualnexa, in Settings → Computers.`;

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const pidFile = () => join(runnerDirectory(), "runner.pid");
/** Asks the runner to end: Windows has no signal for a program without a window. */
const stopFile = () => join(runnerDirectory(), "stop");
const STOP_WAIT_MS = 20_000;

/** npm runs this from the backend folder: a relative path is of where the person typed it. */
const folderOf = (value: string) => resolve(process.env.INIT_CWD ?? process.cwd(), value);

async function addFolder(value: string | undefined): Promise<string> {
  if (!value) throw new Error("Write the folder of the project.");
  const path = folderOf(value);
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`That folder does not exist: ${path}`);

  const inspection = createInspectionService();
  const manifest = await inspection.inspect(basename(path), { type: "LOCAL_PATH", location: path });
  if (manifest.testCatalog.testCount === 0) {
    const found = await new ProjectFinder(inspection).find([path]);
    if (found.length > 0) {
      writeConfig(withRoot(readConfig(), path));
      return `${path}: ${found.length} project(s) to choose in Qualnexa, in Projects → Add project.\n${found.map((item) => `  ${item.shownPath} (${item.frameworks.join(", ")})`).join("\n")}`;
    }
  }
  if (manifest.frameworks.length === 0) throw new Error(`No known test framework was found in ${path}.`);
  writeConfig(withFolder(readConfig(), path, basename(path)));
  return `${basename(path)}: ${manifest.frameworks.map((framework) => framework.displayName).join(", ")}, ${manifest.testCatalog.testCount} tests.`;
}

async function connect(address: string | undefined, code: string | undefined, folder: string | undefined): Promise<void> {
  if (!address || !code) throw new Error("Write the address of Qualnexa and the code shown in Settings → Computers.");
  const server = serverAddress(address);
  // First what can fail here: the code works only once.
  if (folder) console.log(await addFolder(folder));

  const config = readConfig();
  const answer = await new RunnerClient(server).connect({
    code, name: hostname().replace(/\.local$/, "").slice(0, 80) || "Computer", platform: process.platform,
    earlierToken: config.server === server ? config.token : undefined,
  });
  writeConfig({ ...config, server, token: answer.token });
  console.log(`Connected to ${server} as ${answer.name}.`);
}

function isRunning(): boolean {
  try {
    process.kill(Number.parseInt(readFileSync(pidFile(), "utf8"), 10), 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function stopRunning(): Promise<void> {
  if (!isRunning()) return;
  writeFileSync(stopFile(), "");
  for (const end = Date.now() + STOP_WAIT_MS; isRunning() && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 200));
  rmSync(stopFile(), { force: true });
}

function status(): void {
  const config = readConfig();
  console.log(config.token ? `Connected to: ${config.server}` : "Not connected yet.");
  console.log(`Working now: ${isRunning() ? "yes" : "no"}`);
  console.log(`Starts with the computer: ${isInstalled() ? "yes" : "no"}`);
  console.log(config.folders.length > 0 ? `Shared folders:\n${config.folders.map((folder) => `  ${folder.path}`).join("\n")}` : "No shared folders.");
  if (config.roots.length > 0) console.log(`Folders to choose projects from:\n${config.roots.map((root) => `  ${root}`).join("\n")}`);
  console.log(`Its log: ${join(runnerDirectory(), "runner.log")}`);
}

const log = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

async function start(): Promise<void> {
  const { server, token } = readConfig();
  if (!server || !token) throw new Error("This computer is not connected yet. Use `setup` first.");

  const directory = runnerDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // Apart from the data of a local Qualnexa, whatever this terminal had configured.
  process.env.QUALNEXA_DATA_DIR = join(directory, "data");
  delete process.env.QUALNEXA_HOSTED;

  const logFile = join(directory, "runner.log");
  if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > MAX_LOG_BYTES) truncateSync(logFile);

  await openDatabase({ directory: join(directory, "data", "postgres") });
  await recoverInterruptedExecutions();
  writeFileSync(pidFile(), String(process.pid));

  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => stop.abort());
  rmSync(stopFile(), { force: true });
  setInterval(() => { if (existsSync(stopFile())) stop.abort(); }, 1_000).unref();
  log(`Working for ${server}.`);

  try {
    await new RunnerWorker({ client: new RunnerClient(server, token), inspection: createInspectionService(), execution: createExecutionService(), log, signal: stop.signal }).run();
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    // Ending well: starting again would be refused again.
    log("Qualnexa disconnected this computer. Ask for a new code in Settings → Computers and use `setup` again.");
  } finally {
    await flushAllLogs();
    await pendingExecutionWrites();
    await closeDatabase();
    rmSync(pidFile(), { force: true });
  }
}

async function main(): Promise<void> {
  const [command, ...values] = process.argv.slice(2);

  switch (command) {
    case "connect": return connect(values[0], values[1], values[2]);
    case "setup":
      await connect(values[0], values[1], values[2]);
      // The other systems replace the one that runs; Windows would leave two.
      if (process.platform === "win32") await stopRunning();
      install();
      console.log("The runner is working and starts by itself with this computer. You can close this window.");
      return;
    case "add":
      console.log(await addFolder(values[0]));
      console.log("It appears in Qualnexa in less than a minute.");
      return;
    case "remove": {
      const config = readConfig();
      const path = folderOf(values[0] ?? "");
      const folders = config.folders.filter((folder) => folder.path !== path);
      const roots = config.roots.filter((root) => root !== path);
      if (!values[0] || (folders.length === config.folders.length && roots.length === config.roots.length)) throw new Error("That folder is not shared.");
      writeConfig({ ...config, folders, roots });
      console.log("It is no longer shared. Its earlier runs stay in Qualnexa.");
      return;
    }
    case "status": return status();
    case "start": return start();
    case "uninstall":
      uninstall();
      if (process.platform === "win32") await stopRunning();
      console.log(isRunning() && process.platform === "win32" ? "It will not start again. It stops when you sign out of Windows." : "The runner is stopped and will not start again.");
      return;
    default:
      console.log(HELP);
      if (command && command !== "help") process.exitCode = 1;
  }
}

acceptAnyRoot();

try {
  await main();
  process.exit();
} catch (error) {
  console.error(messageOf(error));
  process.exit(1);
}
