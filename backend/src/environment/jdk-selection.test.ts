import assert from "node:assert/strict";
import { test } from "node:test";

import type { JdkCandidate } from "./jdk-discovery.js";
import { selectJavaRuntime } from "./jdk-selection.js";

const jdk = (majorVersion: number, isSystemDefault = false): JdkCandidate => ({ path: `/jdk-${majorVersion}`, version: String(majorVersion), majorVersion, isSystemDefault });

test("uses the installed Java when it is the one of the project", () => {
  const selection = selectJavaRuntime("17", undefined, [jdk(21, true), jdk(17)], true);
  assert.equal(selection.javaHome, "/jdk-17");
  assert.equal(selection.missingJava, undefined);
});

test("downloads the exact version, with the newer one in case it cannot", () => {
  const selection = selectJavaRuntime("11", undefined, [jdk(21, true), jdk(17)], true);
  assert.equal(selection.missingJava, 11);
  assert.equal(selection.javaHome, "/jdk-17");
  assert.equal(selection.readiness?.status, "PASS");
});

test("a computer without Java gets one, also when the project names none", () => {
  assert.equal(selectJavaRuntime("1.8", undefined, [], true).missingJava, 8);
  assert.equal(selectJavaRuntime("unspecified", undefined, [], true).missingJava, 21);
  assert.equal(selectJavaRuntime("unspecified", undefined, [jdk(17, true)], true).missingJava, undefined);
});

test("downloads nothing when it is turned off or the user chose a Java", () => {
  assert.equal(selectJavaRuntime("11", undefined, [jdk(17, true)]).missingJava, undefined);
  assert.equal(selectJavaRuntime("11", "/jdk-17", [jdk(17, true)], true).missingJava, undefined);
});
