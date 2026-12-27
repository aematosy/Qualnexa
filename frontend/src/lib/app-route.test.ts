import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRoute, parseRoute, SECTIONS, sectionOf, SETTINGS_TABS, type AppRoute, type Section } from "./app-route.ts";

test("every route survives a round trip through its address", () => {
  const routes: AppRoute[] = [
    ...(Object.keys(SECTIONS) as Section[])
      .filter((section) => section !== "SETTINGS" && section !== "AI_INSIGHTS")
      .map((section) => ({ view: "SECTION", section }) as AppRoute),
    ...SETTINGS_TABS.map((tab) => ({ view: "SETTINGS", tab }) as AppRoute),
    { view: "AI" },
    { view: "PAIR", pairingId: "x-Y_1" },
    { view: "AI", executionId: "e1" },
    { view: "AI", tab: "APPS" },
    { view: "AI", tab: "ASK", executionId: "e1" },
    { view: "CONNECT_APP", request: "eyJ-_1.sig" },
    { view: "PROJECT", projectId: "a/b c", tab: "OVERVIEW" },
    { view: "PROJECT", projectId: "p1", tab: "RUNS" },
    { view: "RUN", executionId: "e1" },
    { view: "RUN", executionId: "e1", projectId: "p1" },
  ];

  for (const route of routes) assert.deepEqual(parseRoute(formatRoute(route)), route);
});

test("addresses used by emails and older links keep working", () => {
  assert.deepEqual(parseRoute("#/reports/e1"), { view: "RUN", executionId: "e1" });
  assert.deepEqual(parseRoute("#/projects/p1/runs/e1"), { view: "RUN", executionId: "e1", projectId: "p1" });
});

test("an empty, unknown or malformed address opens the dashboard", () => {
  for (const hash of ["", "#", "#/", "#/nope", "#/login"]) {
    assert.deepEqual(parseRoute(hash), { view: "SECTION", section: "DASHBOARD" });
  }
  assert.deepEqual(parseRoute("#/reports/%E0%A4%A"), { view: "RUN", executionId: "%E0%A4%A" });
  assert.deepEqual(parseRoute("#/settings/nope"), { view: "SETTINGS", tab: "PROFILE" });
});

test("a run highlights the section it was opened from", () => {
  assert.equal(sectionOf({ view: "RUN", executionId: "e1" }), "REPORTS");
  assert.equal(sectionOf({ view: "RUN", executionId: "e1", projectId: "p1" }), "PROJECTS");
});
