import { expect, test } from "@playwright/test";

function total(prices: number[]): number {
  return prices.reduce((sum, price) => sum + price, 0);
}

test("adds items to the cart @smoke", async () => {
  expect(total([10, 15])).toBe(25);
});

test("applies a discount", { tag: "@regression" }, async () => {
  expect(total([100]) * 0.9).toBe(90);
});

test("rejects an empty cart (fails on purpose)", { tag: "@regression" }, async () => {
  // Intentional failure: Qualnexa must report FAILED with results.
  expect(total([])).toBe(1);
});
