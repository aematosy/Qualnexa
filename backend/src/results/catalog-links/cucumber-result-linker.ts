import type {
  TestResultLinker,
} from "../../core/execution/contracts.js";

import {
  unique,
} from "../../core/execution/result-linking.js";

const EXAMPLE = /^Example #\d+(?:\.\d+)*$/;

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
      return unique(candidates.filter((candidate) => candidate.name.trim() === suite));
    }

    const byTitle = candidates.filter((candidate) => candidate.name.trim() === name);

    return (
      unique(byTitle.filter((candidate) => candidate.containerName.trim() === suite)) ??
      unique(byTitle)
    );
  }
}
