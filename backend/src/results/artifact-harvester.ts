import {
  cp,
  mkdir,
  readdir,
  rename,
  stat,
} from "node:fs/promises";

import {
  join,
  relative,
} from "node:path";

import type {
  ExecutionArtifact,
} from "../core/execution/model.js";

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
}

/** Report folders Qualnexa asked the framework to write in the execution's reports directory. */
function executionReportSources(
  frameworkId: string,
): string[] {
  return frameworkId === "serenity" ? ["serenity"] : [];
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
      ];

    case "pytest":
      return [
        "htmlcov",
        "report.html",
      ];

    default:
      return [];
  }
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

async function listFilesRecursively(
  root: string,
  current: string,
  collected: ExecutionArtifact[],
): Promise<void> {

  if (
    collected.length >=
    MAX_ARTIFACT_FILES
  ) {
    return;
  }

  const stats =
    await stat(current).catch(
      () => undefined,
    );

  if (stats?.isFile()) {
    collected.push({
      name:
        current.split(/[\\/]/).pop() ??
        current,

      relativePath:
        relative(root, current),

      sizeBytes:
        stats.size,
    });

    return;
  }

  let entries;

  try {
    entries =
      await readdir(
        current,
        {
          withFileTypes: true,
        },
      );
  } catch {
    return;
  }

  for (const entry of entries) {
    if (
      collected.length >=
      MAX_ARTIFACT_FILES
    ) {
      return;
    }

    const fullPath =
      join(current, entry.name);

    if (entry.isDirectory()) {
      await listFilesRecursively(
        root,
        fullPath,
        collected,
      );

      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    const entryStats =
      await stat(fullPath);

    collected.push({
      name: entry.name,

      relativePath:
        relative(root, fullPath),

      sizeBytes:
        entryStats.size,
    });
  }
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

    sources.push(
      ...(present.length > 0
        ? present
        : patternsForFramework(frameworkId, buildToolType)
            .map((pattern) => ({ source: join(workspaceRoot, pattern), destination: pattern }))),
    );
  }

  const collectedFiles:
    ExecutionArtifact[] = [];

  for (const { source: sourcePath, destination: pattern } of sources) {

    if (!(await pathExists(sourcePath))) {
      continue;
    }

    const destinationPath =
      join(
        destinationRoot,
        pattern,
      );

    try {
      await mkdir(
        destinationRoot,
        {
          recursive: true,
        },
      );

      await cp(
        sourcePath,
        destinationPath,
        {
          recursive: true,
        },
      );

      await listFilesRecursively(
        destinationRoot,
        destinationPath,
        collectedFiles,
      );
    } catch {
      // Best-effort harvesting; skip sources that cannot be copied.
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
    };
  } catch {
    // Best-effort bundling; individual report files remain downloadable.
    return undefined;
  }
}
