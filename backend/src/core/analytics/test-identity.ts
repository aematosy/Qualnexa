import type {
  ExecutionTestResult,
} from "../execution/model.js";

type TestRef = Pick<ExecutionTestResult, "catalogTestId" | "suite" | "name">;

const SEPARATOR = "\u001f";

/**
 * Some reports start the name with where the test is, `[1.2:14] Title` (example
 * 2, line 14). The line moves with every edit of the file, so it is not part
 * of the identity; the example is what tells the rows of an outline apart.
 */
function stableName(name: string): string {
  const reference = /^\[\d+(?:\.(\d+))?:\d+\]\s*/.exec(name);
  const title = reference ? name.slice(reference[0].length) : "";
  if (!reference || !title) return name;
  return reference[1] ? `[${reference[1]}] ${title}` : title;
}

/**
 * Identity of a test within a project: its catalog test when the result is
 * linked (so local and CI results of the same test share one history),
 * otherwise its suite and name. URL-safe once encoded.
 */
export function testKeyOf(test: TestRef): string {
  return test.catalogTestId ? `c:${test.catalogTestId}` : `n:${test.suite}${SEPARATOR}${stableName(test.name)}`;
}

/** Whether a result belongs to the test identified by `key`. */
export function matchesTestKey(test: TestRef, key: string): boolean {
  if (key.startsWith("c:")) return test.catalogTestId === key.slice(2);
  if (key.startsWith("n:")) {
    const [suite, name = ""] = key.slice(2).split(SEPARATOR);
    return !test.catalogTestId && test.suite === suite && stableName(test.name) === stableName(name);
  }
  return false;
}

/** Same identity, scoped to a project (keys of cross-project aggregates). */
export function projectTestKey(projectId: string, test: TestRef): string {
  return `${projectId}|${testKeyOf(test)}`;
}
