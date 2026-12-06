import type {
  TestResultLinker,
} from "../../core/execution/contracts.js";

import type {
  SelectedTest,
} from "../../core/execution/model.js";

import {
  unique,
} from "../../core/execution/result-linking.js";

const EXAMPLE = /^Example #\d+(?:\.\d+)*$/;

/** Planned Examples rows carry ` · row N` after the scenario title. */
function title(candidate: SelectedTest): string {
  return candidate.name.replace(/ · row \d+$/, "").trim();
}

/** One test, even when it was planned once per Examples row. */
function sameTest(candidates: SelectedTest[]): SelectedTest | undefined {
  return unique([...new Map(candidates.map((candidate) => [candidate.id, candidate])).values()]);
}

/**
 * Cucumber (and Serenity BDD on top of it) reports the feature title as
 * `classname` and the scenario title as `name`; outline examples come as
 * `Example #1.1` with the outline title as `classname`. Matches the feature
 * first, then a scenario title unique among the planned tests.
 */
export class CucumberResultLinker implements TestResultLinker {
  readonly frameworkIds = ["serenity", "cucumber"];

  link(
    ...[result, candidates]: Parameters<TestResultLinker["link"]>
  ): ReturnType<TestResultLinker["link"]> {

    const name = result.name.trim();
    const suite = result.suite.trim();

    if (EXAMPLE.test(name)) {
      return sameTest(candidates.filter((candidate) => title(candidate) === suite));
    }

    const byTitle = candidates.filter((candidate) => title(candidate) === name);

    return (
      sameTest(byTitle.filter((candidate) => candidate.containerName.trim() === suite)) ??
      sameTest(byTitle)
    );
  }
}
