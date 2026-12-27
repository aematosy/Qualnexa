import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { ProjectManifest } from "../../core/project/model.js";
import { onlyThisRun } from "./only-this-run.js";

test("removes what a run downloaded to try a version, and keeps the rest", async () => {
  const root = mkdtempSync(join(tmpdir(), "qualnexa-tools-"));
  const saved = process.env.QUALNEXA_TOOLS_DIR;
  process.env.QUALNEXA_TOOLS_DIR = root;
  const project = { runtimes: [{ type: "JAVA", versionConstraint: "11" }] } as unknown as ProjectManifest;
  try {
    mkdirSync(join(root, "jdk-11-a"));
    const forget = await onlyThisRun(project, { JAVA: "17" });
    mkdirSync(join(root, "jdk-17-b"));
    mkdirSync(join(root, "maven-3"));
    await forget();
    assert.deepEqual(["jdk-11-a", "jdk-17-b", "maven-3"].map((name) => existsSync(join(root, name))), [true, false, true]);

    // What the project asks for stays for its next runs.
    const keep = await onlyThisRun(project, { JAVA: "11" });
    mkdirSync(join(root, "jdk-11-c"));
    await keep();
    assert.ok(existsSync(join(root, "jdk-11-c")));
  } finally {
    if (saved === undefined) delete process.env.QUALNEXA_TOOLS_DIR; else process.env.QUALNEXA_TOOLS_DIR = saved;
    rmSync(root, { recursive: true, force: true });
  }
});
