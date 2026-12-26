import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { launch, launchAgent, systemdUnit, windowsScript, type Launch } from "./autostart.js";

const what: Launch = {
  node: "/opt/my tools/node", arguments: ["--import", "file:///q%20a/loader.mjs", "/q a/main.ts", "start"], directory: "/q a",
  environment: { PATH: "/usr/bin:/a & b", JAVA_HOME: "/jdk" },
};

test("what starts it exists and never holds the token or a secret of the terminal", () => {
  const real = launch({ PATH: process.env.PATH, JAVA_HOME: "/jdk", DATABASE_URL: "postgres://secret", QUALNEXA_SECRET_KEY: "secret" });
  assert.ok(existsSync(real.node));
  assert.ok(existsSync(fileURLToPath(real.arguments[1] ?? "")) && existsSync(real.arguments[2] ?? ""));
  assert.deepEqual(Object.keys(real.environment).sort(), ["JAVA_HOME", "PATH"]);
});

test("macOS: starts with the session and again if it fails", () => {
  const file = launchAgent(what, "/logs/runner.log");
  assert.match(file, /<string>\/opt\/my tools\/node<\/string>\n {4}<string>--import<\/string>/);
  assert.match(file, /<string>\/usr\/bin:\/a &amp; b<\/string>/);
  assert.match(file, /<key>RunAtLoad<\/key>\n {2}<true\/>/);
});

test("Linux: spaces and percent signs of a path are literal", () => {
  const file = systemdUnit(what);
  assert.match(file, /^ExecStart="\/opt\/my tools\/node" "--import" "file:\/\/\/q%%20a\/loader\.mjs" "\/q a\/main\.ts" "start"$/m);
  assert.match(file, /^Environment="PATH=\/usr\/bin:\/a & b"$/m);
  assert.match(file, /^WantedBy=default\.target$/m);
});

test("Windows: runs without a window, with every path between quotes", () => {
  const file = windowsScript({ ...what, node: "C:\\Program Files\\nodejs\\node.exe", directory: "C:\\q a" });
  assert.match(file, /shell\.CurrentDirectory = "C:\\q a"/);
  assert.match(file, /shell\.Run """C:\\Program Files\\nodejs\\node\.exe"" ""--import"" .*", 0, False/);
});
