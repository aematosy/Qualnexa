import assert from "node:assert/strict";

import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  test,
} from "node:test";

import {
  harvestArtifacts,
  reportZipName,
} from "./artifact-harvester.js";

test("report bundles are named after the project and the start time", () => {
  assert.equal(reportZipName("Karate_v2_demo", new Date(2026, 11, 6, 14, 5)), "karate-v2-demo_061226_1405.zip");
  assert.equal(reportZipName("Automatización QA", new Date(2026, 0, 9, 9, 30)), "automatizacion-qa_090126_0930.zip");
  assert.equal(reportZipName("***", new Date(2026, 0, 9, 9, 30)), "reports_090126_0930.zip");
});

test("Serenity's report comes from the execution's reports directory, not old project output", async () => {
  const base = mkdtempSync(join(tmpdir(), "qualnexa-harvest-"));

  try {
    const project = join(base, "project");
    const reports = join(base, "reports");
    const stale = join(project, "target", "site", "serenity");
    mkdirSync(stale, { recursive: true });
    writeFileSync(join(stale, "old-run.html"), "<html>old</html>");
    writeFileSync(join(stale, "index.html"), "<html>old</html>");

    const fresh = join(reports, "serenity");
    mkdirSync(fresh, { recursive: true });
    writeFileSync(join(fresh, "index.html"), "<html>new</html>");
    writeFileSync(join(fresh, "scenario.html"), "<html>new</html>");

    const artifacts = await harvestArtifacts(project, join(base, "artifacts"), ["serenity"], "MAVEN", {
      reportsDirectory: reports,
      projectName: "serenity-screenplay",
      startedAt: new Date(2026, 11, 6, 14, 29),
    });

    assert.deepEqual(artifacts.map((artifact) => artifact.name), ["serenity-screenplay_061226_1429.zip"]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
