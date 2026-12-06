import type {
  TestResultLinker,
} from "../../core/execution/contracts.js";

import {
  unique,
} from "../../core/execution/result-linking.js";

import {
  pathEndsWith,
} from "./path-match.js";

const FEATURE = /^\[([^\]]+)\]/;

function closestAbove<T extends { line?: number | undefined }>(
  candidates: readonly T[],
  line: number,
): T | undefined {
  return candidates
    .filter((candidate) => candidate.line !== undefined && candidate.line < line)
    .sort((left, right) => (right.line ?? 0) - (left.line ?? 0))[0];
}
const SCENARIO = /^\[[\d.]+:(\d+)\]\s*(.*)$/s;

/**
 * Karate reports `classname="[features/api/create-booking] <feature>"` and
 * `name="[1:9] <scenario>"`: the feature path (classpath-relative, without
 * `.feature`) and the scenario's line. Falls back to the scenario title when
 * the line is not the one the catalog recorded, and maps outline examples
 * (`[1.2:14]`, the Examples row) to the scenario declared above them.
 */
export class KarateResultLinker implements TestResultLinker {
  readonly frameworkIds = ["karate"];

  link(
    ...[result, candidates]: Parameters<TestResultLinker["link"]>
  ): ReturnType<TestResultLinker["link"]> {

    const featurePath = FEATURE.exec(result.suite)?.[1]?.trim();
    const scenario = SCENARIO.exec(result.name);

    if (!featurePath) {
      return undefined;
    }

    const inFeature =
      candidates.filter(
        (candidate) =>
          pathEndsWith(candidate.path, `${featurePath}.feature`),
      );

    const line = scenario ? Number(scenario[1]) : undefined;
    const title = (scenario?.[2] ?? result.name).trim();
    const isExample = /^\[\d+\.\d+:/.test(result.name);

    return (
      unique(inFeature.filter((candidate) => candidate.line === line)) ??
      unique(inFeature.filter((candidate) => candidate.name.trim() === title)) ??
      // Outline examples report the line of their Examples row: they belong
      // to the closest scenario declared above it.
      (isExample && line !== undefined ? closestAbove(inFeature, line) : undefined)
    );
  }
}
