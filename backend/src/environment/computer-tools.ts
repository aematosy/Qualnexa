import { runDoctor } from "./doctor-service.js";
import { DOWNLOADABLE, installedRuntimes, type InstalledRuntime } from "./installed-runtimes.js";

/** What a computer has to run tests, as it tells it to Qualnexa: names and versions, no path. */
export interface ComputerTools {
  tools: { id: string; name: string; version?: string | undefined; found: boolean; prepared?: boolean | undefined }[];
  runtimes: Omit<InstalledRuntime, "path">[];
  downloadable: typeof DOWNLOADABLE;
  checkedAt: string;
}

/** Said apart, with each of their versions. */
const RUNTIMES = new Set(["java", "python", "node"]);

export async function computerTools(): Promise<ComputerTools> {
  const [{ tools, generatedAt }, runtimes] = await Promise.all([runDoctor(), installedRuntimes()]);
  return {
    tools: tools.filter(({ id }) => !RUNTIMES.has(id)).map(({ id, displayName, version, found, prepared }) => ({ id, name: displayName, version, found, prepared })),
    runtimes: runtimes.map(({ path: _path, ...runtime }) => runtime),
    downloadable: tools.some((tool) => tool.prepared !== undefined) ? DOWNLOADABLE : {},
    checkedAt: generatedAt,
  };
}
