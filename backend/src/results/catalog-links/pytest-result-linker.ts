import type {
  TestResultLinker,
} from "../../core/execution/contracts.js";

import {
  unique,
} from "../../core/execution/result-linking.js";

import {
  pathEndsWith,
} from "./path-match.js";

/**
 * Pytest reports `classname="tests.test_cart[.TestCart]"` and
 * `name="test_x[param]"`; the catalog uses node ids
 * (`tests/test_cart.py[::TestCart]::test_x`). Both readings of the last
 * dotted segment (module or class) are tried; only an exact node id counts.
 */
export class PytestResultLinker implements TestResultLinker {
  readonly frameworkIds = ["pytest"];

  link(
    ...[result, candidates]: Parameters<TestResultLinker["link"]>
  ): ReturnType<TestResultLinker["link"]> {

    const base = result.name.replace(/\[.*\]$/s, "");
    const parts = result.suite.split(".").filter(Boolean);

    if (parts.length === 0 || !base) {
      return undefined;
    }

    const nodeIds = new Set<string>([
      `${parts.join("/")}.py::${base}`,
    ]);

    if (parts.length > 1) {
      const module = parts.slice(0, -1).join("/");
      nodeIds.add(`${module}.py::${parts[parts.length - 1]}::${base}`);
    }

    return unique(
      candidates.filter(
        (candidate) =>
          [...nodeIds].some(
            (nodeId) => pathEndsWith(candidate.id, nodeId),
          ),
      ),
    );
  }
}
