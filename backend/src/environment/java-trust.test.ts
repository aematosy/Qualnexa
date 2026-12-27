import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as tls from "node:tls";

import { javaTrustOptions, writeTrustStore } from "./java-trust.js";

test("the list has the format of Java and a seal of its content", () => {
  const store = writeTrustStore([Buffer.from("one"), Buffer.from("two")], 0);
  assert.equal(store.readUInt32BE(0), 0xfeedfeed);
  assert.equal(store.readUInt32BE(8), 2);
  assert.notDeepEqual(store.subarray(-20), writeTrustStore([Buffer.from("one"), Buffer.from("six")], 0).subarray(-20));
});

test("Java is left as it is when there is nothing to add, or it is not known", async () => {
  const folder = mkdtempSync(join(tmpdir(), "qualnexa-trust-"));
  try {
    assert.equal(await javaTrustOptions(folder, []), undefined);
    assert.equal(await javaTrustOptions(folder, [tls.rootCertificates[0] ?? ""]), undefined);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
