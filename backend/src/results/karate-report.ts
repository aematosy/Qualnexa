import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import type { ExecutionResult, ExecutionStepResult, ExecutionTestResult } from "../core/execution/model.js";
import { changedSince, type FileSnapshot } from "./file-snapshot.js";

export interface KarateScenario {
  name: string;
  refId?: string | undefined;
  durationMillis?: number | undefined;
  tags?: string[] | undefined;
  steps?: Array<Omit<ExecutionStepResult, "status" | "durationMs"> & { status?: string; durationMillis?: number }> | undefined;
}

export interface KarateFeature {
  name?: string | undefined;
  path?: string | undefined;
  relativePath?: string | undefined;
  scenarios?: KarateScenario[] | undefined;
}

export interface KarateDetail {
  tags: string[];
  steps: ExecutionStepResult[];
  durationMs?: number | undefined;
}

const MARKER = '<script id="karate-data" type="application/json">';

/** Where Karate writes one HTML page per feature, with Maven and Gradle. */
export function karateFeatureReportDirectories(workspaceRoot: string): string[] {
  return ["target", "build"].map((output) => join(workspaceRoot, output, "karate-reports", "feature-html"));
}

/** What Karate stores inside the page of a feature; undefined for any other page. */
export function readKarateFeature(html: string): KarateFeature | undefined {
  const start = html.indexOf(MARKER);
  const end = start < 0 ? -1 : html.indexOf("</script>", start);
  if (end < 0) return undefined;

  try {
    const value: unknown = JSON.parse(html.slice(start + MARKER.length, end).trim());
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as KarateFeature : undefined;
  } catch {
    return undefined;
  }
}

/** The features of a workspace; files unchanged since `baseline` belong to an earlier execution. */
export async function readKarateFeatures(workspaceRoot: string, baseline?: FileSnapshot): Promise<KarateFeature[]> {
  const features: KarateFeature[] = [];

  for (const directory of karateFeatureReportDirectories(workspaceRoot)) {
    for (const file of await readdir(directory).catch(() => [] as string[])) {
      const path = join(directory, file);
      if (!file.endsWith(".html") || !(await changedSince(baseline, path))) continue;
      const feature = readKarateFeature(await readFile(path, "utf8").catch(() => ""));
      if (feature) features.push(feature);
    }
  }

  return features;
}

const STATUSES = new Set(["PASSED", "FAILED", "SKIPPED"]);

function toDetail(scenario: KarateScenario): KarateDetail {
  return {
    tags: scenario.tags ?? [],
    durationMs: scenario.durationMillis,
    steps: (scenario.steps ?? []).map((step) => {
      const status = step.status?.toUpperCase() ?? "";
      return {
        prefix: step.prefix,
        keyword: step.keyword,
        text: step.text,
        status: STATUSES.has(status) ? status as ExecutionStepResult["status"] : undefined,
        durationMs: step.durationMillis,
        logSegments: step.logSegments,
      };
    }),
  };
}

const keyOf = (suite: string, name: string) => `${suite}\u001f${name}`;

/**
 * Details by JUnit test. Karate 2 names its cases
 * `[features/api/auth] <feature>` and `[1:8] <scenario>`; earlier versions
 * only write the names.
 */
export function indexKarateDetails(features: readonly KarateFeature[]): (test: Pick<ExecutionTestResult, "suite" | "name">) => KarateDetail | undefined {
  const details = new Map<string, KarateDetail>();

  for (const feature of features) {
    const name = feature.name ?? "Karate";
    const path = (feature.relativePath ?? feature.path)?.replace(/^classpath:/, "").replace(/\.feature$/, "");

    for (const scenario of feature.scenarios ?? []) {
      const detail = toDetail(scenario);
      if (path && scenario.refId) details.set(keyOf(`[${path}]`, scenario.refId), detail);
      details.set(keyOf(name, scenario.name), detail);
    }
  }

  return ({ suite, name }) => {
    const path = /^\[[^\]]+\]/.exec(suite)?.[0];
    const refId = /^\[[\d.]+:\d+\]/.exec(name)?.[0];
    return (path && refId ? details.get(keyOf(path, refId)) : undefined) ?? details.get(keyOf(suite, name));
  };
}

/**
 * Adds what the JUnit file of Karate lacks: the steps, the tags and the real
 * time of each scenario (Karate runs first and tells JUnit afterwards, so the
 * XML says that every test took 0 s).
 */
export function withKarateDetails(result: ExecutionResult, features: readonly KarateFeature[]): ExecutionResult {
  if (features.length === 0) return result;
  const find = indexKarateDetails(features);

  return {
    ...result,
    tests: result.tests.map((test) => {
      const detail = find(test);
      return detail
        ? { ...test, durationMs: detail.durationMs ?? test.durationMs, tags: [...new Set([...test.tags, ...detail.tags])], steps: detail.steps }
        : test;
    }),
  };
}
