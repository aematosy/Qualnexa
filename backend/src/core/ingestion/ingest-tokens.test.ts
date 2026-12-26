import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import {
  all,
} from "../../infrastructure/persistence/database.js";

import {
  createIngestToken,
  listIngestTokens,
  revokeIngestToken,
  verifyIngestToken,
} from "./ingest-tokens.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

test("a token is shown once, stored as a hash, verified and revocable", async () => {
  current = await useTempDatabase();
  const { token, info } = await createIngestToken("p1", " github-main ");

  assert.match(token, /^qnx_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/);
  assert.equal(info.name, "github-main");
  assert.ok(!JSON.stringify(await all("SELECT * FROM ingest_tokens")).includes(token.split("_")[2] as string), "secret part never stored");
  assert.ok(!JSON.stringify(await listIngestTokens("p1")).includes(token));
  assert.equal((await listIngestTokens("p1"))[0]?.hint, `qnx_${token.split("_")[1]}…`);

  const verified = await verifyIngestToken(token);
  assert.equal(verified?.projectId, "p1");
  assert.ok((await listIngestTokens("p1"))[0]?.lastUsedAt);

  assert.equal(await verifyIngestToken(`${token.slice(0, -1)}x`), undefined, "wrong secret");
  assert.equal(await verifyIngestToken("qnx_short"), undefined, "malformed");

  await revokeIngestToken(info.id);
  assert.equal(await verifyIngestToken(token), undefined, "revoked");
  assert.ok((await listIngestTokens())[0]?.revokedAt);
});
