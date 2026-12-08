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
  relative,
} from "node:path";

import {
  test,
} from "node:test";

import {
  findFiles,
} from "./file-finder.js";

test("hidden files and directories, including macOS metadata, are skipped", async () => {
  const root = mkdtempSync(join(tmpdir(), "qualnexa-finder-"));

  try {
    const features = join(root, "src", "test", "resources", "features");
    mkdirSync(features, { recursive: true });
    mkdirSync(join(root, ".hidden"));

    writeFileSync(join(features, "login.feature"), "Feature: Login");
    writeFileSync(join(features, "._login.feature"), Buffer.from([0, 5, 22, 7]));
    writeFileSync(join(features, ".DS_Store"), "x");
    writeFileSync(join(root, ".hidden", "secret.feature"), "Feature: Hidden");

    const found = await findFiles(root, (_path, name) => name.endsWith(".feature"));

    assert.deepEqual(
      found.map((path) => relative(root, path)),
      [join("src", "test", "resources", "features", "login.feature")],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
