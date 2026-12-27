import {
  copyFile,
  mkdir,
  readdir,
  rename,
  stat,
} from "node:fs/promises";

import {
  basename,
  dirname,
  join,
  relative,
  sep,
} from "node:path";

import type {
  ExecutionArtifact,
} from "../core/execution/model.js";

import {
  addToSnapshot,
  changedSince,
  listFiles,
  type FileSnapshot,
} from "./file-snapshot.js";

import {
  zipDirectory,
} from "./report-zipper.js";

const MAX_ARTIFACT_FILES = 500;

const MIN_HTML_FILES_FOR_ZIP = 2;

/** `Karate demo` + 2026-12-06 14:30 → `karate-demo_061226_1430.zip` (local time). */
export function reportZipName(
  projectName: string,
  at: Date,
): string {

  const slug =
    projectName
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "reports";

  const two = (value: number) => String(value).padStart(2, "0");

  return `${slug}_${two(at.getDate())}${two(at.getMonth() + 1)}${two(at.getFullYear() % 100)}_${two(at.getHours())}${two(at.getMinutes())}.zip`;
}

export interface HarvestOptions {
  /** The execution's own reports directory (framework reports written there win). */
  reportsDirectory?: string | undefined;
  /** Used to name the zipped bundle. */
  projectName?: string | undefined;
  startedAt?: Date | undefined;
  /** Files that were there before the execution: they are not its artifacts. */
  baseline?: FileSnapshot | undefined;
}

/** Shared by every page of a report; some tools write them only once. */
const STATIC_ASSET = /\.(css|js|mjs|map|woff2?|ttf|eot|svg|ico)$/i;

/** Reports whose tool only rewrites the pages that changed: all their files are current. */
const INCREMENTAL_REPORTS = new Set(["htmlcov"]);

/** Report folders Qualnexa asked the framework to write in the execution's reports directory. */
function executionReportSources(
  frameworkId: string,
): string[] {
  switch (frameworkId) {
    case "serenity": return ["serenity"];
    case "commands": return ["robot"];
    default: return [];
  }
}

function patternsForFramework(
  frameworkId: string,
  buildToolType: string | undefined,
): string[] {

  const isGradle =
    buildToolType?.toUpperCase() ===
    "GRADLE";

  switch (frameworkId) {

    case "karate":
      return [
        join(
          isGradle ? "build" : "target",
          "karate-reports",
        ),
      ];

    case "serenity":
      return [
        join(
          isGradle ? "build" : "target",
          isGradle
            ? join("reports", "serenity")
            : join("site", "serenity"),
        ),
      ];

    case "cucumber":
      return [
        join(
          isGradle ? "build" : "target",
          "cucumber-reports",
        ),
      ];

    case "playwright":
      return [
        "playwright-report",
        "test-results",
      ];

    case "cypress":
      return [
        join("cypress", "screenshots"),
        join("cypress", "videos"),
        join("cypress", "results"),
        join("cypress", "reports"),
        join("reports", "html"),
        "mochawesome-report",
        "allure-report",
      ];

    case "pytest":
      return [
        "htmlcov",
        "report.html",
      ];

    // The reports that these projects usually make by themselves.
    case "junit":
    case "testng":
      return isGradle
        ? [join("build", "reports", "tests"), "test-output"]
        : ["test-output", join("target", "extent-reports"), join("target", "site", "allure-maven-plugin"), "reports", "screenshots"];

    case "webdriverio":
      return ["allure-report", "mochawesome-report", "reports", "screenshots", "errorShots"];

    default:
      return [];
  }
}

/** Folders with no reports: dependencies, compiled code and copies of the sources. */
const NOT_REPORTS = new Set(["node_modules", "classes", "test-classes", "resources", "generated-sources", "generated-test-sources", "dist", "venv", "vendor", "site-packages", "__pycache__", "src"]);
const OUTPUT_ROOTS = new Set(["target", "build", "out"]);
const isPage = (file: string) => /\.html?$/i.test(file);

/** Every page in the project, wherever its tools write them. */
async function pagesIn(folder: string, depth = 0): Promise<string[]> {
  if (depth > 6) return [];
  const pages: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const path = join(folder, entry.name);
    if (entry.isFile() && isPage(entry.name)) pages.push(path);
    else if (entry.isDirectory() && !entry.name.startsWith(".") && !NOT_REPORTS.has(entry.name)) pages.push(...await pagesIn(path, depth + 1));
  }
  return pages;
}

/**
 * The reports that the execution wrote out of the usual folders: many projects
 * choose their own. A page alone among other output, or a whole folder.
 */
async function otherReports(workspaceRoot: string, baseline: FileSnapshot): Promise<string[]> {
  const written: string[] = [];
  for (const page of await pagesIn(workspaceRoot)) {
    if (await changedSince(baseline, page)) written.push(page);
  }
  const alone = (folder: string) => folder === workspaceRoot || OUTPUT_ROOTS.has(basename(folder));
  const sources = [...new Set(written.map((page) => (alone(dirname(page)) ? page : dirname(page))))];
  return sources.filter((source) => !sources.some((other) => other !== source && source.startsWith(other + sep)));
}

async function pathExists(
  path: string,
): Promise<boolean> {

  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Records the framework's report files that exist before an execution. */
export async function snapshotArtifacts(
  workspaceRoot: string,
  frameworkIds: string[],
  buildToolType?: string,
): Promise<FileSnapshot> {

  const snapshot: FileSnapshot = new Map();
  await addToSnapshot(snapshot, await pagesIn(workspaceRoot));

  for (const frameworkId of new Set(frameworkIds)) {
    for (const pattern of patternsForFramework(frameworkId, buildToolType)) {
      await addToSnapshot(
        snapshot,
        await listFiles(join(workspaceRoot, pattern)),
      );
    }
  }

  return snapshot;
}

/** The files of a report folder that belong to the execution. */
async function filesOfExecution(
  source: string,
  baseline: FileSnapshot | undefined,
): Promise<string[]> {

  const files = await listFiles(source);
  const changed = new Set<string>();

  for (const file of files) {
    if (await changedSince(baseline, file)) {
      changed.add(file);
    }
  }

  if (changed.size === 0) {
    return [];
  }

  return INCREMENTAL_REPORTS.has(basename(source))
    ? files
    : files.filter((file) => changed.has(file) || STATIC_ASSET.test(file));
}

function countHtmlArtifacts(
  artifacts: ExecutionArtifact[],
): number {

  return artifacts.filter(
    (artifact) =>
      artifact.name
        .toLowerCase()
        .endsWith(".html"),
  ).length;
}

export async function harvestArtifacts(
  workspaceRoot: string,
  destinationRoot: string,
  frameworkIds: string[],
  buildToolType?: string,
  options: HarvestOptions = {},
): Promise<ExecutionArtifact[]> {

  // Per framework: its report in the execution's reports directory when it
  // was written there, otherwise its usual folders in the project.
  const sources: { source: string; destination: string }[] = [];

  for (const frameworkId of new Set(frameworkIds)) {
    const own =
      options.reportsDirectory
        ? executionReportSources(frameworkId)
            .map((folder) => ({ source: join(options.reportsDirectory as string, folder), destination: folder }))
        : [];

    const present = [];

    for (const candidate of own) {
      if (await pathExists(candidate.source)) {
        present.push(candidate);
      }
    }

    // Its screenshots and videos go with the reports that the project makes, not instead of them.
    const evidence = frameworkId === "cypress" && options.reportsDirectory
      ? [{ source: join(options.reportsDirectory, "cypress"), destination: "cypress" }]
      : [];

    sources.push(
      ...evidence,
      ...(present.length > 0
        ? present
        : patternsForFramework(frameworkId, buildToolType)
            .map((pattern) => ({ source: join(workspaceRoot, pattern), destination: pattern }))),
    );
  }

  const collectedFiles:
    ExecutionArtifact[] = [];

  const collect = async ({ source: sourcePath, destination: pattern }: { source: string; destination: string }) => {
    for (const file of await filesOfExecution(sourcePath, options.baseline)) {
      const destination =
        join(destinationRoot, pattern, relative(sourcePath, file));

      try {
        await mkdir(dirname(destination), { recursive: true });
        await copyFile(file, destination);

        if (collectedFiles.length < MAX_ARTIFACT_FILES) {
          collectedFiles.push({
            name: basename(destination),
            relativePath: relative(destinationRoot, destination).split(sep).join("/"),
            sizeBytes: (await stat(destination)).size,
          });
        }
      } catch {
        // Best-effort harvesting; skip files that cannot be copied.
      }
    }
  };

  for (const source of sources) await collect(source);

  // Without knowing what was there before, an old report could pass for this one.
  if (options.baseline && countHtmlArtifacts(collectedFiles) === 0) {
    for (const source of await otherReports(workspaceRoot, options.baseline)) {
      await collect({ source, destination: relative(workspaceRoot, source) });
    }
  }

  if (
    countHtmlArtifacts(collectedFiles) >=
    MIN_HTML_FILES_FOR_ZIP
  ) {
    const bundle =
      await bundleReportsAsZip(
        destinationRoot,
        reportZipName(
          options.projectName ?? "reports",
          options.startedAt ?? new Date(),
        ),
      );

    if (bundle) {
      // Multiple HTML reports were generated: surface only the zipped
      // bundle in the UI to avoid overwhelming the user with every
      // individual asset (CSS/JS/images/per-feature HTML). The
      // individual files remain on disk inside destinationRoot and are
      // included in the zip; they are just not listed separately here.
      return [bundle];
    }
  }

  return collectedFiles;
}

async function bundleReportsAsZip(
  destinationRoot: string,
  zipName: string,
): Promise<ExecutionArtifact | undefined> {

  const temporaryZipPath =
    `${destinationRoot}.tmp-${Date.now()}.zip`;

  const finalZipPath =
    join(
      destinationRoot,
      zipName,
    );

  try {
    await zipDirectory(
      destinationRoot,
      temporaryZipPath,
    );

    await rename(
      temporaryZipPath,
      finalZipPath,
    );

    const stats =
      await stat(finalZipPath);

    return {
      name: zipName,

      relativePath:
        zipName,

      sizeBytes:
        stats.size,

      hasReport: true,
    };
  } catch {
    // Best-effort bundling; individual report files remain downloadable.
    return undefined;
  }
}
