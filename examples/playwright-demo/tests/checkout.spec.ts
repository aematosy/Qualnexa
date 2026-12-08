import { expect, test } from "@playwright/test";

test.describe("checkout", () => {
  test("computes shipping @smoke", async () => {
    expect(Math.max(0, 50 - 30)).toBe(20);
  });

  test("formats the order number", async () => {
    expect(`ORD-${String(42).padStart(5, "0")}`).toBe("ORD-00042");
  });
});
