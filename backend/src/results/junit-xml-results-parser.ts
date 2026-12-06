import {
  readFile,
  readdir,
  stat,
} from "node:fs/promises";

import {
  join,
} from "node:path";

import {
  XMLParser,
} from "fast-xml-parser";

import type {
  ExecutionResult,
} from "../core/execution/model.js";

const REPORT_DIRECTORY_NAMES =
  new Set([
    "surefire-reports",
    "failsafe-reports",
  ]);

const GRADLE_TEST_RESULTS_SUFFIX =
  join(
    "test-results",
    "test",
  );

const MAX_SCAN_DEPTH = 6;

async function findReportDirectories(
  root: string,
): Promise<string[]> {

  const found: string[] = [];

  async function visit(
    directory: string,
    depth: number,
  ): Promise<void> {

    if (depth > MAX_SCAN_DEPTH) {
      return;
    }

    let entries;

    try {
      entries =
        await readdir(
          directory,
          {
            withFileTypes: true,
          },
        );
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const fullPath =
        join(
          directory,
          entry.name,
        );

      if (
        REPORT_DIRECTORY_NAMES.has(
          entry.name,
        ) ||
        fullPath.endsWith(
          GRADLE_TEST_RESULTS_SUFFIX,
        )
      ) {
        found.push(fullPath);
        continue;
      }

      if (
        entry.name.startsWith(".") ||
        entry.name === "node_modules"
      ) {
        continue;
      }

      await visit(
        fullPath,
        depth + 1,
      );
    }
  }

  await visit(root, 0);

  return found;
}

function asRecord(
  value: unknown,
): Record<string, unknown> | undefined {

  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    return value as
      Record<string, unknown>;
  }

  return undefined;
}

function toArray(
  value: unknown,
): unknown[] {

  if (value === undefined || value === null) {
    return [];
  }

  return Array.isArray(value)
    ? value
    : [value];
}

function toNumber(
  value: unknown,
): number {

  const parsed =
    Number(value);

  return Number.isFinite(parsed)
    ? parsed
    : 0;
}

/** Report file path → `mtimeMs:size`, taken before an execution starts. */
export type ReportSnapshot = Map<string, string>;

async function signature(
  filePath: string,
): Promise<string | undefined> {
  try {
    const stats = await stat(filePath);
    return `${stats.mtimeMs}:${stats.size}`;
  } catch {
    return undefined;
  }
}

/**
 * Records the report files that exist before an execution, so that only
 * files it creates or rewrites are counted afterwards — even when the
 * previous execution finished a moment earlier.
 */
export async function snapshotReports(
  roots: string[],
): Promise<ReportSnapshot> {

  const snapshot: ReportSnapshot = new Map();

  for (const directory of await reportDirectories(roots)) {
    let files: string[];

    try {
      files = await readdir(directory);
    } catch {
      continue;
    }

    for (const file of files) {
      if (file.startsWith(".") || !file.toLowerCase().endsWith(".xml")) {
        continue;
      }

      const filePath = join(directory, file);
      const fileSignature = await signature(filePath);

      if (fileSignature) {
        snapshot.set(filePath, fileSignature);
      }
    }
  }

  return snapshot;
}

async function reportDirectories(
  roots: string[],
): Promise<string[]> {
  return [
    ...new Set(
      (
        await Promise.all(
          roots.map(
            (root) =>
              findReportDirectories(root),
          ),
        )
      ).flat(),
    ),
  ];
}

/**
 * Aggregates the JUnit XML reports found under any of `roots` (the project
 * and, when it declares one elsewhere, its build output directory). With a
 * `baseline`, files left unchanged since it was taken are ignored.
 */
export async function parseJunitXmlResults(
  roots: string[],
  baseline?: ReportSnapshot | undefined,
): Promise<ExecutionResult | undefined> {

  const directories =
    await reportDirectories(roots);

  if (directories.length === 0) {
    return undefined;
  }

  const parser =
    new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: true,
    });

  let total = 0;
  let failed = 0;
  let skipped = 0;
  let flaky = 0;
  let durationSeconds = 0;
  let parsedAnyFile = false;

  for (const directory of directories) {
    let files;

    try {
      files =
        await readdir(directory);
    } catch {
      continue;
    }

    for (const file of files) {
      // Skip macOS metadata files (._TEST-x.xml) next to the reports.
      if (
        file.startsWith(".") ||
        !file.toLowerCase().endsWith(".xml")
      ) {
        continue;
      }

      const filePath =
        join(directory, file);

      if (baseline) {
        const current =
          await signature(filePath);

        if (
          !current ||
          baseline.get(filePath) === current
        ) {
          // Left over from a previous execution (build tools do not always
          // clean their report directories): not part of this one.
          continue;
        }
      }

      let xml: string;

      try {
        xml =
          await readFile(
            filePath,
            "utf8",
          );
      } catch {
        continue;
      }

      let document: unknown;

      try {
        document =
          parser.parse(xml);
      } catch {
        continue;
      }

      const suite =
        asRecord(
          asRecord(document)
            ?.testsuite,
        );

      if (!suite) {
        continue;
      }

      parsedAnyFile = true;

      total +=
        toNumber(
          suite["@_tests"],
        );

      failed +=
        toNumber(
          suite["@_failures"],
        ) +
        toNumber(
          suite["@_errors"],
        );

      skipped +=
        toNumber(
          suite["@_skipped"],
        );

      durationSeconds +=
        toNumber(
          suite["@_time"],
        );

      const testcases =
        toArray(
          suite.testcase,
        )
          .map(asRecord)
          .filter(
            (
              value,
            ): value is Record<string, unknown> =>
              value !== undefined,
          );

      for (const testcase of testcases) {
        const hasFlakyMarker =
          testcase["flakyFailure"] !==
            undefined ||
          testcase["flakyError"] !==
            undefined ||
          testcase["rerunFailure"] !==
            undefined;

        const terminallyFailed =
          testcase["failure"] !==
            undefined ||
          testcase["error"] !==
            undefined;

        if (hasFlakyMarker && !terminallyFailed) {
          flaky += 1;
        }
      }
    }
  }

  if (!parsedAnyFile) {
    return undefined;
  }

  const passed =
    Math.max(
      0,
      total - failed - skipped,
    );

  return {
    total,
    passed,
    failed,
    skipped,
    flaky,

    durationMs:
      Math.round(
        durationSeconds * 1000,
      ),

    source:
      "junit-xml",
  };
}
