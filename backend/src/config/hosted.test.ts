import assert from "node:assert/strict";
import { test } from "node:test";

import { applyHostedDefaults, hostedProblems, isHosted } from "./hosted.js";

const S3 = { QUALNEXA_S3_ENDPOINT: "https://s3.test", QUALNEXA_S3_BUCKET: "bucket", QUALNEXA_S3_ACCESS_KEY_ID: "id", QUALNEXA_S3_SECRET_ACCESS_KEY: "s3-secret-value" };
const READY = {
  DATABASE_URL: "postgresql://db.test/q", QUALNEXA_SECRET_KEY: "k".repeat(32), QUALNEXA_ADMIN_EMAILS: "ana@team.test",
  RESEND_API_KEY: "re_1", EMAIL_FROM: "a@b.test", FRONTEND_URL: "https://q.test", ...S3,
};

test("publishing is an explicit switch", () => {
  assert.equal(isHosted({}), false);
  assert.equal(isHosted({ NODE_ENV: "production" }), false);
  assert.equal(isHosted({ QUALNEXA_HOSTED: "true" }), true);
});

test("names everything that is missing, without values", () => {
  assert.deepEqual(hostedProblems(READY), []);
  const all = hostedProblems({}).join("\n");
  for (const name of ["DATABASE_URL", "QUALNEXA_SECRET_KEY", "QUALNEXA_ADMIN_EMAILS", "RESEND_API_KEY", "EMAIL_FROM", "FRONTEND_URL", "QUALNEXA_S3_"]) assert.match(all, new RegExp(name));

  const wrong = hostedProblems({ ...READY, QUALNEXA_SECRET_KEY: "short-key", FRONTEND_URL: "http://q.test", QUALNEXA_S3_BUCKET: "" }).join("\n");
  assert.match(wrong, /too short/);
  assert.match(wrong, /https:/);
  assert.match(wrong, /QUALNEXA_S3_BUCKET/);
  assert.doesNotMatch(wrong, /short-key|s3-secret-value/);
});

test("a permanent disk replaces the file service", () => {
  const { QUALNEXA_S3_ENDPOINT: _a, QUALNEXA_S3_BUCKET: _b, QUALNEXA_S3_ACCESS_KEY_ID: _c, QUALNEXA_S3_SECRET_ACCESS_KEY: _d, ...rest } = READY;
  assert.equal(hostedProblems(rest).length, 1);
  assert.deepEqual(hostedProblems({ ...rest, QUALNEXA_DATA_DIR: "/disk" }), []);
});

test("takes the address the hosting gives, unless there is one", () => {
  const env: NodeJS.ProcessEnv = { RENDER_EXTERNAL_URL: "https://q.onrender.com" };
  applyHostedDefaults(env);
  assert.deepEqual([env.FRONTEND_URL, env.HOST], ["https://q.onrender.com", "0.0.0.0"]);
  const own: NodeJS.ProcessEnv = { RENDER_EXTERNAL_URL: "https://q.onrender.com", FRONTEND_URL: "https://own.test" };
  applyHostedDefaults(own);
  assert.equal(own.FRONTEND_URL, "https://own.test");
});
