import { statSync } from "node:fs";
import { basename } from "node:path";

import { COMMANDS } from "../adapters/frameworks/command-framework-adapter.js";
import { readConfig, withFolder, withRoot, writeConfig } from "./config.js";
import { ProjectFinder, type Inspector } from "./find-projects.js";

/** Opens the window of this system to choose a folder; undefined when the person closes it. */
export type PickFolder = (signal: AbortSignal, startIn?: string) => Promise<string | undefined>;

/** This system cannot open a window to choose a folder, or it failed: not that the person closed it. */
export class NoPickerError extends Error {}

/** One project, or a folder with several to choose from Qualnexa. */
export type Shared = { type: "ONE"; id: string; name: string; summary: string } | { type: "SEVERAL"; found: { shownPath: string; frameworks: string[] }[] };

/** Shares a folder of this computer. Fails when it has no tests, or cannot be read. */
export async function shareFolder(path: string, inspection: Inspector): Promise<Shared> {
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`That folder does not exist: ${path}`);

  const name = basename(path) || path;
  const manifest = await inspection.inspect(name, { type: "LOCAL_PATH", location: path });
  // A folder with only commands may hold projects that Qualnexa knows better, as a repository with several does.
  const known = manifest.frameworks.some((framework) => framework.id !== COMMANDS);
  if (manifest.testCatalog.testCount === 0 || !known) {
    const found = await new ProjectFinder(inspection).find([path]);
    if (found.length > 0) {
      writeConfig(withRoot(readConfig(), path));
      return { type: "SEVERAL", found };
    }
  }
  if (manifest.frameworks.length === 0) throw new Error(`No tests were found in ${name}. Qualnexa looks for the test tool of the project (Cypress, Playwright, Selenium, REST Assured, Appium, Serenity, Karate, Pytest and others) or for a command that runs its tests, such as the "test" script of package.json.`);
  writeConfig(withFolder(readConfig(), path, name));
  const id = readConfig().folders.find((folder) => folder.path === path)?.id ?? "";
  return { type: "ONE", id, name, summary: `${manifest.frameworks.map((framework) => framework.displayName).join(", ")}, ${manifest.testCatalog.testCount} tests` };
}
