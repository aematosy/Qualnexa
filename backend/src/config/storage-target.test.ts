import assert from "node:assert/strict";
import { test } from "node:test";

import { storageTarget } from "./storage-target.js";

const ENV = {
  QUALNEXA_S3_ENDPOINT: "https://account.r2.cloudflarestorage.com",
  QUALNEXA_S3_BUCKET: "qualnexa",
  QUALNEXA_S3_ACCESS_KEY_ID: "id",
  QUALNEXA_S3_SECRET_ACCESS_KEY: "secret",
};

test("without variables, files stay in the data directory", () => {
  assert.equal(storageTarget({}), undefined);
  assert.equal(storageTarget({ QUALNEXA_S3_ENDPOINT: " ", QUALNEXA_S3_BUCKET: "" }), undefined);
});

test("an incomplete configuration names what is missing", () => {
  assert.throws(() => storageTarget({ ...ENV, QUALNEXA_S3_ACCESS_KEY_ID: "", QUALNEXA_S3_SECRET_ACCESS_KEY: undefined }), /set QUALNEXA_S3_ACCESS_KEY_ID, QUALNEXA_S3_SECRET_ACCESS_KEY\.$/);
});

test("accepts the address as Cloudflare shows it, with the bucket at the end", () => {
  assert.deepEqual(storageTarget({ ...ENV, QUALNEXA_S3_ENDPOINT: `${ENV.QUALNEXA_S3_ENDPOINT}/qualnexa/` }), {
    endpoint: ENV.QUALNEXA_S3_ENDPOINT, bucket: "qualnexa", accessKeyId: "id", secretAccessKey: "secret", region: "auto",
  });
  assert.equal(storageTarget({ ...ENV, QUALNEXA_S3_REGION: "eu-west-1" })?.region, "eu-west-1");
});

test("the keys only travel over https, except to this machine", () => {
  assert.throws(() => storageTarget({ ...ENV, QUALNEXA_S3_ENDPOINT: "http://files.example.com" }), /https/);
  assert.throws(() => storageTarget({ ...ENV, QUALNEXA_S3_ENDPOINT: "account.r2" }), /must be a URL/);
  assert.equal(storageTarget({ ...ENV, QUALNEXA_S3_ENDPOINT: "http://127.0.0.1:9000" })?.endpoint, "http://127.0.0.1:9000");
});
