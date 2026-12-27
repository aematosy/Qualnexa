import { readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join, sep } from "node:path";

import semver from "semver";

import { toolsDirectory } from "../config/tools-dir.js";
import type { RuntimeType } from "../core/project/model.js";
import { findExecutable } from "./find-executable.js";
import { discoverJdks } from "./jdk-discovery.js";
import { probeCommand } from "./tool-probe.js";

export interface InstalledRuntime {
  type: RuntimeType;
  version: string;
  /** Of the computer, or one that Qualnexa downloaded to its folder. */
  origin: "COMPUTER" | "QUALNEXA";
  /** The one that answers in a terminal. */
  isDefault: boolean;
  /** Its program. It never leaves the computer. */
  path: string;
}

const isWindows = process.platform === "win32";

async function foldersOf(parent: string, matches = /^/): Promise<string[]> {
  const names = await readdir(parent).catch(() => []);
  return names.filter((name) => matches.test(name)).map((name) => join(parent, name));
}

const PYTHONS = ["3.9", "3.10", "3.11", "3.12", "3.13", "3.14"];

/** Folders where the version managers keep one of each. */
async function nodeFolders(): Promise<string[]> {
  const home = homedir();
  const bin = (folder: string) => isWindows ? folder : join(folder, "bin");
  return [
    ...(await foldersOf(toolsDirectory(), /^node-v/)).map(bin),
    ...isWindows
      ? await foldersOf(process.env.NVM_HOME ?? join(process.env.APPDATA ?? home, "nvm"), /^v\d/)
      : (await foldersOf(join(process.env.NVM_DIR ?? join(home, ".nvm"), "versions", "node"), /^v\d/)).map(bin),
    ...(await foldersOf(join(home, ".local", "share", "fnm", "node-versions"), /^v\d/)).map((folder) => bin(join(folder, "installation"))),
    ...(await foldersOf("/opt/homebrew/opt", /^node(@\d+)?$/)).map(bin),
    ...(await foldersOf("/usr/local/opt", /^node(@\d+)?$/)).map(bin),
  ];
}

async function pythonFolders(): Promise<string[]> {
  const bin = (folder: string) => isWindows ? folder : join(folder, "bin");
  return [
    ...(await foldersOf(join(toolsDirectory(), "python"), /^cpython-/)).map(bin),
    ...(await foldersOf(join(process.env.PYENV_ROOT ?? join(homedir(), ".pyenv"), "versions"), /^\d/)).map(bin),
    ...isWindows ? await foldersOf(join(process.env.LOCALAPPDATA ?? homedir(), "Programs", "Python"), /^Python\d/) : [],
  ];
}

async function probeAll(type: RuntimeType, programs: (string | undefined)[], pattern: RegExp): Promise<InstalledRuntime[]> {
  const [first, ...others] = programs;
  const tools = toolsDirectory() + sep;
  const found = await Promise.all([...new Set([first, ...others])].map(async (path): Promise<(InstalledRuntime & { real: string }) | undefined> => {
    if (!path) return undefined;
    const { found: works, version } = await probeCommand(path, ["--version"], pattern);
    return works && version ? { type, version, path, real: await realpath(path).catch(() => path), origin: path.startsWith(tools) ? "QUALNEXA" : "COMPUTER", isDefault: path === first } : undefined;
  }));
  const seen = new Set<string>();
  return found.filter((item) => item !== undefined).filter(({ real }) => !seen.has(real) && Boolean(seen.add(real))).map(({ real: _real, ...item }) => item);
}

export async function installedNodes(): Promise<InstalledRuntime[]> {
  const folders = (await nodeFolders()).map((folder) => findExecutable("node", folder));
  return probeAll("NODE", [findExecutable("node"), ...folders], /v([\w.-]+)/);
}

export async function installedPythons(): Promise<InstalledRuntime[]> {
  const main = isWindows ? "python" : "python3";
  const path = [process.env.PATH ?? "", ...isWindows ? [] : ["/opt/homebrew/bin", "/usr/local/bin"]].join(delimiter);
  const managed = (await pythonFolders()).map((folder) => findExecutable(main, folder) ?? findExecutable("python", folder));
  return probeAll("PYTHON", [findExecutable(main), ...PYTHONS.map((version) => findExecutable(`python${version}`, path)), ...managed], /Python ([\w.-]+)/);
}

async function installedJavas(): Promise<InstalledRuntime[]> {
  const tools = toolsDirectory() + sep;
  return (await discoverJdks()).flatMap((jdk) => jdk.version ? [{
    type: "JAVA" as const, version: jdk.version, path: jdk.path, isDefault: jdk.isSystemDefault, origin: jdk.path.startsWith(tools) ? "QUALNEXA" as const : "COMPUTER" as const,
  }] : []);
}

/** Folder of an installed Node.js that is good for `range`, the newest one. */
export async function nodeFolderFor(range: string): Promise<{ folder: string; version: string } | undefined> {
  const [best] = (await installedNodes()).filter(({ version }) => semver.satisfies(version, range)).sort((a, b) => semver.rcompare(a.version, b.version));
  return best && { folder: dirname(best.path), version: best.version };
}

/** An installed Python of that version: "3.12". */
export async function pythonProgramFor(version: string): Promise<string | undefined> {
  return (await installedPythons()).find((item) => item.version === version || item.version.startsWith(`${version}.`))?.path;
}

export async function installedRuntimes(): Promise<InstalledRuntime[]> {
  return (await Promise.all([installedJavas(), installedPythons(), installedNodes()])).flat();
}

/** What can be downloaded for a run, the newest first. */
export const DOWNLOADABLE: Partial<Record<RuntimeType, string[]>> = {
  // There is no Java 8 for a Mac with an Apple chip.
  JAVA: ["25", "21", "17", "11", ...process.platform === "darwin" && process.arch === "arm64" ? [] : ["8"]],
  PYTHON: ["3.14", "3.13", "3.12", "3.11", "3.10"],
  NODE: ["24", "22", "20"],
};
