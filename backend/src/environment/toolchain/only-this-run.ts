import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { toolsDirectory } from "../../config/tools-dir.js";
import type { ProjectManifest, RuntimeType } from "../../core/project/model.js";
import type { ToolVersions } from "../../core/project/tool-versions.js";

/** In the name of a Python environment made for one run. */
export const ONLY_THIS_RUN = "-only-";

const FOLDERS: Partial<Record<RuntimeType, { parent: string; matches: RegExp }[]>> = {
  JAVA: [{ parent: "", matches: /^jdk-/ }],
  NODE: [{ parent: "", matches: /^node-v/ }],
  PYTHON: [{ parent: "python", matches: /^cpython-/ }, { parent: "environments", matches: /-only-[\d.]+$/ }],
};

async function present(types: RuntimeType[]): Promise<string[]> {
  const lists = await Promise.all(types.flatMap((type) => FOLDERS[type] ?? []).map(async (place) => {
    const parent = join(toolsDirectory(), place.parent);
    return (await readdir(parent).catch(() => [])).filter((name) => place.matches.test(name)).map((name) => join(parent, name));
  }));
  return lists.flat();
}

/**
 * A version that someone chose to try, and that had to be downloaded, does not
 * stay in the computer: the returned function removes it. The one that the
 * project asks for stays, so that it is not downloaded in each run.
 */
export async function onlyThisRun(project: ProjectManifest, versions: ToolVersions | undefined): Promise<() => Promise<void>> {
  const types = project.runtimes.filter(({ type, versionConstraint }) => versions?.[type] && versions[type] !== versionConstraint).map(({ type }) => type);
  if (types.length === 0) return async () => undefined;
  const before = new Set(await present(types));
  return async () => {
    for (const folder of await present(types)) if (!before.has(folder)) await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  };
}
