/** The line of `[1.2:14] Title` moves with every edit; the example (2) does not. */
function stableName(name: string): string {
  const reference = /^\[\d+(?:\.(\d+))?:\d+\]\s*/.exec(name);
  const title = reference ? name.slice(reference[0].length) : "";
  if (!reference || !title) return name;
  return reference[1] ? `[${reference[1]}] ${title}` : title;
}

/** Same identity as the backend (core/analytics/test-identity.ts). */
export function testKeyOf(test: { catalogTestId?: string; suite: string; name: string }): string {
  return test.catalogTestId ? `c:${test.catalogTestId}` : `n:${test.suite}\u001f${stableName(test.name)}`;
}

export const NO_VALUE = "__none__";

export function dimensionLabel(value: string, dimension: "environment" | "branch"): string {
  return value === NO_VALUE ? (dimension === "environment" ? "No environment" : "No branch") : value;
}
