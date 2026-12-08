import { defineConfig } from "@playwright/test";

// No browser projects: the demo tests do not use the `page` fixture, so
// Playwright runs them without downloading or launching any browser.
export default defineConfig({
  testDir: "./tests",
  reporter: "list",
});
