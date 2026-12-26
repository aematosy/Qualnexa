import type {
  TestResultLinker,
} from "../../core/execution/contracts.js";

import type {
  SelectedTest,
} from "../../core/execution/model.js";

import {
  unique,
} from "../../core/execution/result-linking.js";

import {
  pathEndsWith,
} from "./path-match.js";

const FEATURE = /^\[([^\]]+)\]/;

/** The scenario's own line: catalog ids are `path:line`, even when a run targets an Examples row. */
function scenarioLine(candidate: SelectedTest): number | undefined {
  const fromId = /:(\d+)$/.exec(candidate.id)?.[1];
  return fromId ? Number(fromId) : candidate.line;
}

/** Planned Examples rows carry ` · row N` after the scenario title. */
function title(candidate: SelectedTest): string {
  return candidate.name.replace(/ · row \d+$/, "").trim();
}

/** One test, even when it was planned once per Examples row. */
function sameTest(candidates: SelectedTest[]): SelectedTest | undefined {
  return unique([...new Map(candidates.map((candidate) => [candidate.id, candidate])).values()]);
}

function closestAbove(
  candidates: readonly SelectedTest[],
  line: number,
): SelectedTest | undefined {
  return sameTest(
    candidates
      .filter((candidate) => (scenarioLine(candidate) ?? Infinity) < line)
      .sort((left, right) => (scenarioLine(right) ?? 0) - (scenarioLine(left) ?? 0))
      .filter((candidate, _, sorted) => scenarioLine(candidate) === scenarioLine(sorted[0] as SelectedTest)),
  );
}

const SCENARIO = /^\[[\d.]+:(\d+)\]\s*(.*)$/s;

/**
 * Karate reports `classname="[features/api/create-booking] <feature>"` and
 * `name="[1:9] <scenario>"`: the feature path (classpath-relative, without
 * `.feature`) and the scenario's line. Falls back to the scenario title when
 * the line is not the one the catalog recorded, and maps outline examples
 * (`[1.2:14]`, the Examples row) to the scenario declared above them.
 *
 * Karate 1 with Surefire writes only the path (`demo/create-booking`), and
 * Gradle only the Java class: then line and title together must point to a
 * single planned scenario.
 */
export class KarateResultLinker implements TestResultLinker {
  readonly frameworkIds = ["karate"];

  link(
    ...[result, candidates]: Parameters<TestResultLinker["link"]>
  ): ReturnType<TestResultLinker["link"]> {

    const featurePath = FEATURE.exec(result.suite)?.[1]?.trim() ?? result.suite.trim();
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
    const scenarioTitle = (scenario?.[2] ?? result.name).trim();

    if (inFeature.length === 0 && !FEATURE.test(result.suite)) {
      return sameTest(candidates.filter((candidate) => candidate.line === line && title(candidate) === scenarioTitle));
    }

    const isExample = /^\[\d+\.\d+:/.test(result.name);

    return (
      sameTest(inFeature.filter((candidate) => candidate.line === line)) ??
      sameTest(inFeature.filter((candidate) => title(candidate) === scenarioTitle)) ??
      // Outline examples report the line of their Examples row: they belong
      // to the closest scenario declared above it.
      (isExample && line !== undefined ? closestAbove(inFeature, line) : undefined)
    );
  }
}
