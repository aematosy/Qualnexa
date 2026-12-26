import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";

import { readKarateFeature } from "./karate-report.js";
import { readWithin, reportEntryPage } from "./report-archive.js";

test("a report starts at its least nested page, and there at the best known name", () => {
  assert.equal(reportEntryPage(["site/data/index.html", "site/other.html", "site/index.html"]), "site/index.html");
  assert.equal(reportEntryPage(["r/a.html", "r/karate-summary.html"]), "r/karate-summary.html");
  assert.equal(reportEntryPage(["report.html"]), "report.html");
  assert.equal(reportEntryPage(["trace.zip", "a.txt"]), undefined);
});

test("a file that grows more than it declares is refused", async () => {
  await assert.rejects(readWithin(Readable.from([Buffer.alloc(8), Buffer.alloc(8)]), 10), /too large/);
  assert.equal((await readWithin(Readable.from([Buffer.alloc(8)]), 10)).length, 8);
});

test("a page that is not from Karate, or is cut, has no data", () => {
  assert.equal(readKarateFeature("<html></html>"), undefined);
  assert.equal(readKarateFeature('<script id="karate-data" type="application/json">{"a":</script>'), undefined);
});
