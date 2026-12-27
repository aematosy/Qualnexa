import assert from "node:assert/strict";

import {
  existsSync,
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
  snapshotArtifacts,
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

test("a report keeps its unchanged styles, and coverage its unchanged pages", async () => {
  const base = mkdtempSync(join(tmpdir(), "qualnexa-harvest-"));

  try {
    for (const [file, content] of [["cucumber-reports/old.html", "old"], ["cucumber-reports/style.css", "css"]] as const) {
      mkdirSync(join(base, "target", "cucumber-reports"), { recursive: true });
      writeFileSync(join(base, "target", file), content);
    }
    mkdirSync(join(base, "htmlcov"));
    writeFileSync(join(base, "htmlcov", "index.html"), "old");
    writeFileSync(join(base, "htmlcov", "module.html"), "unchanged");

    const frameworks = ["cucumber", "pytest"];
    const baseline = await snapshotArtifacts(base, frameworks, "MAVEN");
    const collect = async (to: string) =>
      (await harvestArtifacts(base, join(base, to), frameworks, "MAVEN", { baseline })).map((artifact) => artifact.relativePath).sort();

    assert.deepEqual(await collect("nothing"), []);

    writeFileSync(join(base, "target", "cucumber-reports", "new.html"), "new");
    assert.deepEqual(await collect("one"), ["target/cucumber-reports/new.html", "target/cucumber-reports/style.css"]);

    rmSync(join(base, "target"), { recursive: true });
    writeFileSync(join(base, "htmlcov", "index.html"), "new");
    await harvestArtifacts(base, join(base, "two"), frameworks, "MAVEN", { baseline });
    assert.ok(existsSync(join(base, "two", "htmlcov", "module.html")));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("a report is found wherever the project writes it, and only the one of this execution", async () => {
  const base = mkdtempSync(join(tmpdir(), "qualnexa-harvest-"));
  const write = (file: string, content: string) => {
    mkdirSync(join(base, file, ".."), { recursive: true });
    writeFileSync(join(base, file), content);
  };

  try {
    write("docs/guide.html", "old");
    write("target/reports/previous.html", "old");
    const baseline = await snapshotArtifacts(base, ["junit"], "MAVEN");
    const collect = async (to: string, before: typeof baseline | undefined) =>
      (await harvestArtifacts(base, join(base, ".out", to), ["junit"], "MAVEN", { baseline: before })).map((artifact) => artifact.relativePath);

    write("target/classes/page.html", "compiled");
    write("node_modules/tool/index.html", "dependency");
    assert.deepEqual(await collect("nothing", baseline), []);

    write("target/reports/extent-report.html", "new");
    assert.deepEqual(await collect("one", baseline), ["target/reports/extent-report.html"]);
    assert.deepEqual(await collect("unknown", undefined), []);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
