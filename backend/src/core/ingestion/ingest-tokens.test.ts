import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

import {
  createIngestToken,
  listIngestTokens,
  revokeIngestToken,
  verifyIngestToken,
} from "./ingest-tokens.js";

let current: ReturnType<typeof useTempDatabase> | undefined;
afterEach(() => {
  current?.dispose();
  current = undefined;
});

test("a token is shown once, stored as a hash, verified and revocable", () => {
  current = useTempDatabase();
  const { token, info } = createIngestToken("p1", " github-main ");

  assert.match(token, /^qnx_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/);
  assert.equal(info.name, "github-main");
  assert.ok(!JSON.stringify(getDatabase().prepare("SELECT * FROM ingest_tokens").all()).includes(token.split("_")[2] as string), "secret part never stored");
  assert.ok(!JSON.stringify(listIngestTokens("p1")).includes(token));
  assert.equal(listIngestTokens("p1")[0]?.hint, `qnx_${token.split("_")[1]}…`);

  const verified = verifyIngestToken(token);
  assert.equal(verified?.projectId, "p1");
  assert.ok(listIngestTokens("p1")[0]?.lastUsedAt);

  assert.equal(verifyIngestToken(`${token.slice(0, -1)}x`), undefined, "wrong secret");
  assert.equal(verifyIngestToken("qnx_short"), undefined, "malformed");

  revokeIngestToken(info.id);
  assert.equal(verifyIngestToken(token), undefined, "revoked");
  assert.ok(listIngestTokens()[0]?.revokedAt);
});
