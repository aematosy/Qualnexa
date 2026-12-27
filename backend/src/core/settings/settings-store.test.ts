import assert from "node:assert/strict";

import {
  randomBytes,
} from "node:crypto";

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
  configureSecretKey,
  decryptSecret,
  encryptSecret,
} from "./secret-box.js";

import {
  describeSettings,
  effectiveEnv,
  updateSettings,
} from "./settings-store.js";

import {
  SettingValidationError,
} from "./settings-catalog.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

const OWNER = { workspace: INITIAL_WORKSPACE, owner: true };

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

const SECRET = "sk-test-0123456789abcdefa1b2";

test("secrets are encrypted at rest and only their last 4 characters are visible", async () => {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));

  const views = await updateSettings(OWNER, { OPENAI_API_KEY: SECRET, QUALNEXA_AI_PROVIDER: "OpenAI", QUALNEXA_AI_MODEL: "gpt-test" }, "admin@example.com", {});
  const stored = JSON.stringify(await all("SELECT * FROM settings"));

  assert.ok(!stored.includes(SECRET), "the secret is never stored in clear");
  assert.ok(!JSON.stringify(views).includes(SECRET), "the secret is never returned");

  const key = views.find((view) => view.key === "OPENAI_API_KEY");
  assert.equal(key?.set, true);
  assert.equal(key?.hint, "…a1b2");
  assert.equal(key?.value, undefined);
  assert.equal(key?.updatedBy, "admin@example.com");
  assert.equal(views.find((view) => view.key === "QUALNEXA_AI_PROVIDER")?.value, "openai", "enums are normalised");

  const env = await effectiveEnv(INITIAL_WORKSPACE, {});
  assert.equal(env.OPENAI_API_KEY, SECRET, "services read the decrypted value");
  assert.equal(env.QUALNEXA_AI_MODEL, "gpt-test");

  await updateSettings(OWNER, { OPENAI_API_KEY: null }, "admin@example.com", {});
  assert.equal((await effectiveEnv(INITIAL_WORKSPACE, {})).OPENAI_API_KEY, undefined, "null clears a setting");
});

test("environment variables win over saved settings and lock them", async () => {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));
  await updateSettings(OWNER, { QUALNEXA_AI_MODEL: "from-ui" }, "admin", {});

  const env = { QUALNEXA_AI_MODEL: "from-env" };
  assert.equal((await effectiveEnv(INITIAL_WORKSPACE, env)).QUALNEXA_AI_MODEL, "from-env");

  const view = (await describeSettings(OWNER, env)).find((item) => item.key === "QUALNEXA_AI_MODEL");
  assert.equal(view?.source, "environment");
  assert.equal(view?.locked, true);

  await assert.rejects(() => updateSettings(OWNER, { QUALNEXA_AI_MODEL: "x" }, "admin", env), SettingValidationError);
});

test("invalid values and unknown keys are rejected without writing anything", async () => {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));

  for (const changes of [
    { QUALNEXA_SESSION_DAYS: 0 },
    { QUALNEXA_AI_PROVIDER: "nothing" },
    { QUALNEXA_AI_BASE_URL: "ftp://x" },
    { QUALNEXA_ALLOWED_DOMAINS: "not a domain" },
    { EMAIL_FROM: "nobody" },
    { QUALNEXA_OPEN_SIGNUP: "yes" },
    { QUALNEXA_PUBLIC_URL: "http://x" },
  ]) {
    await assert.rejects(() => updateSettings(OWNER, { QUALNEXA_AI_MODEL: "ok", ...changes }, "admin", {}), SettingValidationError, JSON.stringify(changes));
  }

  assert.equal((await all("SELECT * FROM settings")).length, 0);

  const views = await updateSettings(OWNER, { QUALNEXA_ALLOWED_DOMAINS: "Company.com, @partner.io", QUALNEXA_OPEN_SIGNUP: true, QUALNEXA_SESSION_DAYS: "30" }, "admin", {});
  assert.equal(views.find((view) => view.key === "QUALNEXA_ALLOWED_DOMAINS")?.value, "company.com,partner.io");
  assert.equal(views.find((view) => view.key === "QUALNEXA_OPEN_SIGNUP")?.value, "true");
});

test("a secret sealed with another master key is reported as unreadable, not used", async () => {
  current = await useTempDatabase();
  configureSecretKey(randomBytes(32));
  await updateSettings(OWNER, { RESEND_API_KEY: "re_0123456789abcdef" }, "admin", {});

  configureSecretKey(randomBytes(32));
  assert.equal((await effectiveEnv(INITIAL_WORKSPACE, {})).RESEND_API_KEY, undefined);
  const view = (await describeSettings(OWNER, {})).find((item) => item.key === "RESEND_API_KEY");
  assert.equal(view?.unreadable, true);
  assert.equal(view?.set, false);
});

test("sealed values are authenticated", () => {
  const key = randomBytes(32);
  const sealed = encryptSecret("value", key);
  assert.equal(decryptSecret(sealed, key), "value");
  const parts = sealed.split(":");
  parts[3] = Buffer.from("tampered").toString("base64");
  assert.equal(decryptSecret(parts.join(":"), key), undefined);
});
