import type {
  TestResultLinker,
} from "./contracts.js";

import type {
  ExecutionResult,
  SelectedTest,
} from "./model.js";

/**
 * Links each test result to the planned catalog test it belongs to, using
 * the linkers of the project's frameworks in order, and gives it that test's
 * labels. Unlinked results are returned unchanged.
 */
export function linkTestResults(
  result: ExecutionResult,
  candidates: readonly SelectedTest[],
  frameworkIds: readonly string[],
  linkers: readonly TestResultLinker[],
): ExecutionResult {

  const applicable =
    frameworkIds.flatMap(
      (frameworkId) =>
        linkers.filter(
          (linker) =>
            linker.frameworkIds.includes(frameworkId),
        ),
    );

  if (applicable.length === 0 || candidates.length === 0) {
    return result;
  }

  return {
    ...result,

    tests:
      result.tests.map(
        (test) => {
          for (const linker of applicable) {
            const match =
              linker.link(test, candidates);

            if (match) {
              return {
                ...test,
                catalogTestId: match.id,
                tags: [
                  ...new Set([
                    ...match.labels,
                    ...test.tags,
                  ]),
                ],
              };
            }
          }

          return test;
        },
      ),
  };
}

/** The single element of `values`, or undefined when there are none or several. */
export function unique<T>(
  values: readonly T[],
): T | undefined {

  return values.length === 1
    ? values[0]
    : undefined;
}
