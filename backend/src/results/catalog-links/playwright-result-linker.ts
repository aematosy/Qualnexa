import type {
  TestResultLinker,
} from "../../core/execution/contracts.js";

import {
  unique,
} from "../../core/execution/result-linking.js";

import {
  pathEndsWith,
} from "./path-match.js";

const TITLE_SEPARATOR = " › ";

/**
 * Playwright reports `classname` as the spec path relative to `testDir` and
 * `name` as the title path (`describe › test`). The catalog keeps the spec
 * path relative to the project and the test's own title, so a result links
 * when exactly one planned test in that spec has that title.
 */
export class PlaywrightResultLinker implements TestResultLinker {
  readonly frameworkIds = ["playwright"];

  link(
    ...[result, candidates]: Parameters<TestResultLinker["link"]>
  ): ReturnType<TestResultLinker["link"]> {

    const title =
      result.name.split(TITLE_SEPARATOR).pop()?.trim();

    if (!title || !result.suite) {
      return undefined;
    }

    return unique(
      candidates.filter(
        (candidate) =>
          candidate.name.trim() === title &&
          pathEndsWith(candidate.path, result.suite.replaceAll("\\", "/")),
      ),
    );
  }
}
