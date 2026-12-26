import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compactNumber,
  displayTestName,
  formatDay,
  formatElapsed,
  formatPercent,
  formatRelativeTime,
  niceTicks,
  rateDelta,
  relativeDelta,
} from "./analytics-format.ts";

test("percentages never invent a value", () => {
  assert.equal(formatPercent(null), "—");
  assert.equal(formatPercent(0), "0%");
  assert.equal(formatPercent(0.8461), "85%");
  assert.equal(formatPercent(0.034), "3.4%");
  assert.equal(formatPercent(1), "100%");
});

test("deltas: points for rates, percent for counts, nothing without a base", () => {
  assert.deepEqual(rateDelta(0.6, 0.5), { text: "+10 pts", direction: "up" });
  assert.deepEqual(rateDelta(0.5, 0.6), { text: "−10 pts", direction: "down" });
  assert.deepEqual(rateDelta(0.5, 0.5), { text: "±0 pts", direction: "flat" });
  assert.equal(rateDelta(0.5, null), null);
  assert.deepEqual(relativeDelta(15, 10), { text: "+50%", direction: "up" });
  assert.equal(relativeDelta(5, 0), null);
});

test("numbers, times and axis ticks", () => {
  assert.equal(compactNumber(1284), "1,284");
  assert.equal(compactNumber(12900), "12.9K");
  const now = Date.parse("2026-12-06T10:00:00.000Z");
  assert.equal(formatRelativeTime("2026-12-06T09:59:50.000Z", now), "just now");
  assert.equal(formatRelativeTime("2026-12-06T09:55:00.000Z", now), "5 min ago");
  assert.equal(formatRelativeTime("2026-12-06T07:00:00.000Z", now), "3 h ago");
  assert.equal(formatRelativeTime("2026-12-04T10:00:00.000Z", now), "2 d ago");
  assert.equal(formatDay("2026-12-06"), "Dec 6");
  assert.equal(formatElapsed(65_000), "1:05");
  assert.equal(formatElapsed(3_725_000), "1:02:05");
  assert.deepEqual(niceTicks(3), [0, 1, 2, 3]);
  assert.deepEqual(niceTicks(9), [0, 5, 10]);
  assert.deepEqual(niceTicks(0), [0, 1]);
  assert.deepEqual(niceTicks(37), [0, 10, 20, 30, 40]);
});

test("Karate run prefixes are hidden in test names", () => {
  assert.equal(displayTestName("[1.2:14] Consultar reservas"), "Consultar reservas · example 2");
  assert.equal(displayTestName("[3:8] Listar"), "Listar");
  assert.equal(displayTestName("checkout › ship [x]"), "checkout › ship [x]");
});
