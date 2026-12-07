import type {
  ExecutionTestResult,
} from "../execution/model.js";

type TestRef = Pick<ExecutionTestResult, "catalogTestId" | "suite" | "name">;

const SEPARATOR = "\u001f";

/**
 * Identity of a test within a project: its catalog test when the result is
 * linked (so local and CI results of the same test share one history),
 * otherwise its suite and name. URL-safe once encoded.
 */
export function testKeyOf(test: TestRef): string {
  return test.catalogTestId ? `c:${test.catalogTestId}` : `n:${test.suite}${SEPARATOR}${test.name}`;
}

/** Whether a result belongs to the test identified by `key`. */
export function matchesTestKey(test: TestRef, key: string): boolean {
  if (key.startsWith("c:")) return test.catalogTestId === key.slice(2);
  if (key.startsWith("n:")) {
    const [suite, name] = key.slice(2).split(SEPARATOR);
    return !test.catalogTestId && test.suite === suite && test.name === name;
  }
  return false;
}

/** Same identity, scoped to a project (keys of cross-project aggregates). */
export function projectTestKey(projectId: string, test: TestRef): string {
  return `${projectId}|${testKeyOf(test)}`;
}
