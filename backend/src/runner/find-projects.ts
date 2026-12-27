import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";

import { COMMANDS } from "../adapters/frameworks/command-framework-adapter.js";
import { MAX_FOUND } from "../core/runners/protocol.js";
import type { ProjectInspectionService } from "../core/inspection/project-inspection-service.js";

/** Reads what tests there are in a folder. */
export type Inspector = Pick<ProjectInspectionService, "inspect">;

const MAX_DEPTH = 4;
const MAX_FOLDERS = 5_000;
/** Folders that tools write, never someone's project. */
const SKIPPED = new Set(["node_modules", "target", "build", "dist", "out", "bin", "venv", "vendor", "coverage", "Library"]);
/** A folder with one of these is worth reading; what it is, the inspection says. */
const BUILD_FILE = /^(pom\.xml|build\.gradle(\.kts)?|package\.json|pyproject\.toml|setup\.py|setup\.cfg|pytest\.ini|tox\.ini|conftest\.py|requirements[\w.-]*\.txt|Pipfile)$/;

export interface FoundProject {
  /** Means nothing outside this process. */
  id: string;
  name: string;
  path: string;
  /** As its user would recognise it: from the shared folder on. */
  shownPath: string;
  frameworks: string[];
}

/** Looks for test projects inside the folders that were authorised for it. */
export class ProjectFinder {
  private readonly ids = new Map<string, string>();
  /** What each folder was the last time, and when its build files changed. */
  private readonly known = new Map<string, { version: string; frameworks: string[] }>();

  constructor(private readonly inspection: Inspector) {}

  async find(roots: string[]): Promise<FoundProject[]> {
    const found = new Map<string, FoundProject>();
    for (const root of roots) await this.search(root, found);
    return [...found.values()];
  }

  private async search(root: string, found: Map<string, FoundProject>): Promise<void> {
    let level = [root];
    let visited = 0;

    for (let depth = 0; depth <= MAX_DEPTH && level.length > 0; depth += 1) {
      const next: string[] = [];
      for (const folder of level) {
        visited += 1;
        if (visited > MAX_FOLDERS || found.size >= MAX_FOUND) return;
        // One that cannot be read is left out, not a failure of the rest. Links are not followed: they may lead outside.
        const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
        const files = entries.filter((entry) => entry.isFile() && BUILD_FILE.test(entry.name)).map((entry) => join(folder, entry.name));

        const frameworks = files.length > 0 ? await this.frameworksOf(folder, files) : [];
        if (frameworks.length > 0) {
          found.set(folder, { id: this.idOf(folder), name: basename(folder), path: folder, shownPath: [basename(root), ...relative(root, folder).split(sep)].filter(Boolean).join("/"), frameworks });
          continue;
        }
        next.push(...entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !SKIPPED.has(entry.name)).map((entry) => join(folder, entry.name)));
      }
      level = next;
    }
  }

  private idOf(folder: string): string {
    const id = this.ids.get(folder) ?? randomUUID();
    this.ids.set(folder, id);
    return id;
  }

  private async frameworksOf(folder: string, files: string[]): Promise<string[]> {
    const version = (await Promise.all(files.map(async (file) => `${file}:${(await stat(file).catch(() => undefined))?.mtimeMs}`))).join("|");
    const known = this.known.get(folder);
    if (known?.version === version) return known.frameworks;

    // Any program has a "test" script: only the ones with a test tool are offered.
    const frameworks = await this.inspection.inspect(basename(folder), { type: "LOCAL_PATH", location: folder })
      .then((manifest) => manifest.testCatalog.testCount > 0 && manifest.frameworks.some((framework) => framework.id !== COMMANDS) ? manifest.frameworks.map((framework) => framework.displayName) : [])
      .catch(() => []);
    this.known.set(folder, { version, frameworks });
    return frameworks;
  }
}
