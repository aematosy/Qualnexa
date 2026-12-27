import type { TestResultLinker } from "../../core/execution/contracts.js";
import { unique } from "../../core/execution/result-linking.js";
import { pathEndsWith } from "./path-match.js";

/** Catalog and results both have the file and the names of the groups; Vitest writes them with ">". */
export class JsResultLinker implements TestResultLinker {
  readonly frameworkIds = ["cypress", "webdriverio", "jest", "vitest", "mocha"];

  link(...[result, candidates]: Parameters<TestResultLinker["link"]>): ReturnType<TestResultLinker["link"]> {
    const same = (name: string) => name.replaceAll(" › ", " > ").trim();
    const title = same(result.name);
    return unique(candidates.filter((candidate) =>
      pathEndsWith(candidate.path, result.suite.replaceAll("\\", "/")) &&
      // Rows of a Scenario Outline keep the name of the scenario.
      (same(candidate.name) === title || candidate.path.endsWith(".feature") && title.split(" > ").at(-1)?.replace(/ \(example #\d+\)$/, "") === candidate.name)));
  }
}
