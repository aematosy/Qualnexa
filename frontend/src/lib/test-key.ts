/** Same identity as the backend (core/analytics/test-identity.ts). */
export function testKeyOf(test: { catalogTestId?: string; suite: string; name: string }): string {
  return test.catalogTestId ? `c:${test.catalogTestId}` : `n:${test.suite}\u001f${test.name}`;
}

export const NO_VALUE = "__none__";

export function dimensionLabel(value: string, dimension: "environment" | "branch"): string {
  return value === NO_VALUE ? (dimension === "environment" ? "No environment" : "No branch (local runs)") : value;
}
