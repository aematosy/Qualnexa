import { join, resolve } from "node:path";

import { acceptAnyRoot } from "../config/allowed-roots.js";
import { createInspectionService } from "../composition.js";
import { isInstalled, uninstall } from "./autostart.js";
import { readConfig, runnerDirectory, serverAddress, writeConfig } from "./config.js";
import { connectTo, isRunning, keepRunning, stopRunning } from "./setup.js";
import { pickFolder } from "./folder-picker.js";
import { shareFolder } from "./share-folder.js";
import { start } from "./start.js";
import { messageOf } from "./worker.js";

const HELP = `Runs the tests of this computer from a published Qualnexa.

  npm run runner -- setup <address> <code> [folder]   Connect and start with the computer; folders are chosen in Qualnexa
  npm run runner -- connect <address> <code> [folder] The same without starting: for \`start\`
  npm run runner -- add <folder>                      Share a project, or a folder with several to choose in Qualnexa
  npm run runner -- remove <folder>                   Stop sharing a folder
  npm run runner -- status                            See how it is
  npm run runner -- start                             Run it here, in this window
  npm run runner -- uninstall                         Stop it and do not start with the computer

The address and the code are in Qualnexa, in Settings → Computers.`;

/** npm runs this from the backend folder: a relative path is of where the person typed it. */
const folderOf = (value: string) => resolve(process.env.INIT_CWD ?? process.cwd(), value);

async function addFolder(value: string | undefined): Promise<string> {
  if (!value) throw new Error("Write the folder of the project.");
  const path = folderOf(value);
  const shared = await shareFolder(path, createInspectionService());
  return shared.type === "ONE"
    ? `${shared.name}: ${shared.summary}.`
    : `${path}: ${shared.found.length} project(s) to choose in Qualnexa, in Projects → Add project.\n${shared.found.map((item) => `  ${item.shownPath} (${item.frameworks.join(", ")})`).join("\n")}`;
}

async function connect(address: string | undefined, code: string | undefined, folder: string | undefined): Promise<void> {
  if (!address || !code) throw new Error("Write the address of Qualnexa and the code shown in Settings → Computers.");
  // First what can fail here: the code works only once.
  serverAddress(address);
  if (folder) console.log(await addFolder(folder));
  const { server, name } = await connectTo(address, code);
  console.log(`Connected to ${server} as ${name}.`);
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

async function main(): Promise<void> {
  const [command, ...values] = process.argv.slice(2);

  switch (command) {
    case "connect": return connect(values[0], values[1], values[2]);
    case "setup":
      await connect(values[0], values[1], values[2]);
      await keepRunning();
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
    case "start": return start({ pickFolder });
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
