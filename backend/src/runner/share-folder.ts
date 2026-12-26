import { statSync } from "node:fs";
import { basename } from "node:path";

import type { ProjectInspectionService } from "../core/inspection/project-inspection-service.js";
import { readConfig, withFolder, withRoot, writeConfig } from "./config.js";
import { ProjectFinder } from "./find-projects.js";

/** Opens the window of this system to choose a folder; undefined when the person closes it. */
export type PickFolder = (signal: AbortSignal, startIn?: string) => Promise<string | undefined>;

/** This system cannot open a window to choose a folder, or it failed: not that the person closed it. */
export class NoPickerError extends Error {}

/** One project, or a folder with several to choose from Qualnexa. */
export type Shared = { type: "ONE"; id: string; name: string; summary: string } | { type: "SEVERAL"; found: { shownPath: string; frameworks: string[] }[] };

/** Shares a folder of this computer. Fails when it has no tests, or cannot be read. */
export async function shareFolder(path: string, inspection: ProjectInspectionService): Promise<Shared> {
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`That folder does not exist: ${path}`);

  const name = basename(path) || path;
  const manifest = await inspection.inspect(name, { type: "LOCAL_PATH", location: path });
  if (manifest.testCatalog.testCount === 0) {
    const found = await new ProjectFinder(inspection).find([path]);
    if (found.length > 0) {
      writeConfig(withRoot(readConfig(), path));
      return { type: "SEVERAL", found };
    }
  }
  if (manifest.frameworks.length === 0) throw new Error(`No known test framework was found in ${name}.`);
  writeConfig(withFolder(readConfig(), path, name));
  const id = readConfig().folders.find((folder) => folder.path === path)?.id ?? "";
  return { type: "ONE", id, name, summary: `${manifest.frameworks.map((framework) => framework.displayName).join(", ")}, ${manifest.testCatalog.testCount} tests` };
}
