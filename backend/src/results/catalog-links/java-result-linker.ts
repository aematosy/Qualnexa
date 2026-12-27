import type { TestResultLinker } from "../../core/execution/contracts.js";
import { unique } from "../../core/execution/result-linking.js";
import { classOfPath } from "../../adapters/frameworks/java-test-parser.js";

/** Maven writes the class and the method; Gradle, the title that the test shows. */
export class JavaResultLinker implements TestResultLinker {
  readonly frameworkIds = ["junit", "testng"];

  link(...[result, candidates]: Parameters<TestResultLinker["link"]>): ReturnType<TestResultLinker["link"]> {
    const [outer = "", ...nested] = result.suite.split("$");
    // `sum(int)[2]`, `sum{int}[2]`, `sum[2]`: one run of a test with parameters.
    const method = result.name.replace(/\s*[[({].*$/, "");
    return unique(candidates.filter((candidate) => {
      if (classOfPath(candidate.path) !== outer) return false;
      const own = candidate.id.slice(candidate.id.indexOf("#") + 1);
      return own === [...nested, method].join("$") || candidate.name === result.name || own === [...nested, result.name].join("$");
    }));
  }
}
