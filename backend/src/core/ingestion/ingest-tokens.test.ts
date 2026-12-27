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
import { registerCiProject } from "../project/ci-project.js";
import { run } from "../../infrastructure/persistence/database.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

test("a token is shown once, stored as a hash, verified and revocable", async () => {
  current = await useTempDatabase();
  await registerCiProject(INITIAL_WORKSPACE, "p1").then((project) => run("UPDATE projects SET id = 'p1' WHERE id = ?", project.id));
  const { token, info } = await createIngestToken("p1", " github-main ");

  assert.match(token, /^qnx_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/);
  assert.equal(info.name, "github-main");
  assert.ok(!JSON.stringify(await all("SELECT * FROM ingest_tokens")).includes(token.split("_")[2] as string), "secret part never stored");
  assert.ok(!JSON.stringify(await listIngestTokens(INITIAL_WORKSPACE, "p1")).includes(token));
  assert.equal((await listIngestTokens(INITIAL_WORKSPACE, "p1"))[0]?.hint, `qnx_${token.split("_")[1]}…`);

  const verified = await verifyIngestToken(token);
  assert.equal(verified?.projectId, "p1");
  assert.ok((await listIngestTokens(INITIAL_WORKSPACE, "p1"))[0]?.lastUsedAt);

  assert.equal(await verifyIngestToken(`${token.slice(0, -1)}x`), undefined, "wrong secret");
  assert.equal(await verifyIngestToken("qnx_short"), undefined, "malformed");

  await revokeIngestToken(INITIAL_WORKSPACE, info.id);
  assert.equal(await verifyIngestToken(token), undefined, "revoked");
  assert.ok((await listIngestTokens(INITIAL_WORKSPACE))[0]?.revokedAt);
});
