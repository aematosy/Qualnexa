import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import {
  readAccountConfig,
} from "./account-config.js";

import {
  AccountService,
} from "./account-service.js";

import {
  AccountError,
  countUserSessions,
  createSession,
  getAccount,
  resolveSession,
  updateMembership,
} from "./account-store.js";

import {
  devMailboxMessages,
} from "./mailer.js";

let current: ReturnType<typeof useTempDatabase> | undefined;
afterEach(() => {
  current?.dispose();
  current = undefined;
});

const PASSWORD = "correct-horse-battery";

function service(env: NodeJS.ProcessEnv = {}) {
  current = useTempDatabase();
  return new AccountService(() => readAccountConfig({ FRONTEND_URL: "http://app.test", ...env }));
}

/** The token of the latest dev email sent to `to` for `page`. */
function tokenFromMailbox(to: string, page: string): string {
  const mail = devMailboxMessages().find((item) => item.to === to && item.text.includes(`/#/auth/${page}?token=`));
  assert.ok(mail, `no ${page} email for ${to}`);
  return decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)?.[1] ?? "");
}

async function rejects(promise: Promise<unknown> | (() => unknown), code: string) {
  await assert.rejects(async () => (typeof promise === "function" ? promise() : promise), (error: unknown) => error instanceof AccountError && error.code === code);
}

test("the first account is ADMIN and must verify its email before signing in", async () => {
  const accounts = service();
  assert.equal(accounts.isFirstAccount(), true);

  const { account, delivery } = await accounts.register({ name: "Ada", email: "Ada@Example.com", password: PASSWORD });
  assert.equal(account.role, "ADMIN");
  assert.equal(account.email, "ada@example.com");
  assert.equal(delivery, "dev");

  await rejects(accounts.login("ada@example.com", PASSWORD), "unverified");

  const token = tokenFromMailbox("ada@example.com", "verify");
  const verified = accounts.verifyEmail(token);
  assert.equal(verified.verified, true);
  assert.throws(() => accounts.verifyEmail(token), (error: unknown) => error instanceof AccountError && error.code === "invalid_token", "single use");

  assert.equal((await accounts.login("ADA@example.com", PASSWORD)).id, account.id);
  await rejects(accounts.login("ada@example.com", "wrong-password-123"), "invalid_credentials");
  await rejects(accounts.login("ghost@example.com", PASSWORD), "invalid_credentials");
});

test("after the first account, sign-up needs an invitation, an allowed domain or open sign-up", async () => {
  const accounts = service({ QUALNEXA_ALLOWED_DOMAINS: "company.com" });
  await accounts.register({ name: "Ada", email: "ada@company.com", password: PASSWORD });

  await rejects(accounts.register({ name: "Eve", email: "eve@other.io", password: PASSWORD }), "not_invited");
  const { account } = await accounts.register({ name: "Luis", email: "luis@company.com", password: PASSWORD });
  assert.equal(account.role, "MEMBER");

  assert.throws(() => accounts.signInWithProvider({ provider: "google", subject: "g-eve", email: "eve@other.io", emailVerified: true }), (error: unknown) => error instanceof AccountError && error.code === "not_invited");

  const open = new AccountService(() => readAccountConfig({ FRONTEND_URL: "http://app.test", QUALNEXA_OPEN_SIGNUP: "true" }));
  assert.equal((await open.register({ name: "Eve", email: "eve@other.io", password: PASSWORD })).account.role, "MEMBER");
});

test("QUALNEXA_ADMIN_EMAILS reserves the first account", async () => {
  const accounts = service({ QUALNEXA_ADMIN_EMAILS: "boss@company.com" });
  await rejects(accounts.register({ name: "Eve", email: "eve@company.com", password: PASSWORD }), "not_invited");
  assert.equal((await accounts.register({ name: "Boss", email: "boss@company.com", password: PASSWORD })).account.role, "ADMIN");
});

test("an invitation creates a verified account with its role, once", async () => {
  const accounts = service();
  const { account: admin } = await accounts.register({ name: "Ada", email: "ada@example.com", password: PASSWORD });

  const { invitation } = await accounts.invite(admin, "new@else.org", "ADMIN");
  assert.equal(accounts.listInvitations().length, 1);
  const token = tokenFromMailbox("new@else.org", "invite");
  assert.equal(accounts.invitation(token).invitedBy, "Ada");

  const joined = await accounts.acceptInvitation(token, "New", PASSWORD);
  assert.equal(joined.role, "ADMIN");
  assert.equal(joined.verified, true);
  assert.equal(accounts.listInvitations().length, 0);
  await rejects(accounts.acceptInvitation(token, "Again", PASSWORD), "invalid_invitation");
  await rejects(accounts.invite(admin, "new@else.org", "MEMBER"), "exists");

  // A cancelled invitation cannot be used, and Google sign-in honours a pending one.
  const second = await accounts.invite(admin, "cancel@else.org", "MEMBER");
  const cancelledToken = tokenFromMailbox("cancel@else.org", "invite");
  accounts.cancelInvitation(second.invitation.id);
  await rejects(accounts.acceptInvitation(cancelledToken, "X", PASSWORD), "invalid_invitation");

  await accounts.invite(admin, "guest@else.org", "MEMBER");
  const viaGoogle = accounts.signInWithProvider({ provider: "google", subject: "g-guest", email: "Guest@Else.org", emailVerified: true, name: "Guest" });
  assert.equal(viaGoogle.role, "MEMBER");
  assert.deepEqual(viaGoogle.providers, ["google"]);
  assert.equal(invitation.role, "ADMIN");
});

test("provider sign-in links to the account with the same email and needs a verified email", async () => {
  const accounts = service();
  const { account } = await accounts.register({ name: "Ada", email: "ada@example.com", password: PASSWORD });

  assert.throws(() => accounts.signInWithProvider({ provider: "github", subject: "42", email: "ada@example.com", emailVerified: false }), (error: unknown) => error instanceof AccountError && error.code === "oauth_email");

  // The unverified password sign-up is taken over by the verified owner: its password is dropped.
  const linked = accounts.signInWithProvider({ provider: "github", subject: "42", email: "ada@example.com", emailVerified: true });
  assert.equal(linked.id, account.id);
  assert.equal(linked.verified, true);
  assert.equal(linked.hasPassword, false);
  assert.equal(linked.role, "ADMIN");

  // Next time the identity is found by its subject, even if the email changed at the provider.
  assert.equal(accounts.signInWithProvider({ provider: "github", subject: "42", email: "ada@new-mail.dev", emailVerified: true }).id, account.id);
});

test("the last active administrator cannot be demoted or disabled; disabling closes sessions", async () => {
  const accounts = service({ QUALNEXA_OPEN_SIGNUP: "true" });
  const { account: admin } = await accounts.register({ name: "Ada", email: "ada@example.com", password: PASSWORD });
  accounts.verifyEmail(tokenFromMailbox("ada@example.com", "verify"));

  assert.throws(() => updateMembership(admin.id, { role: "MEMBER" }), (error: unknown) => error instanceof AccountError && error.code === "last_admin");
  assert.throws(() => updateMembership(admin.id, { status: "DISABLED" }), (error: unknown) => error instanceof AccountError && error.code === "last_admin");

  const { account: member } = await accounts.register({ name: "Bo", email: "bo@example.com", password: PASSWORD });
  accounts.verifyEmail(tokenFromMailbox("bo@example.com", "verify"));
  const session = createSession(member.id, 14);
  assert.equal(resolveSession(session, 14)?.id, member.id);

  updateMembership(member.id, { status: "DISABLED" });
  assert.equal(resolveSession(session, 14), undefined);
  assert.equal(countUserSessions(member.id), 0);
  await rejects(accounts.login("bo@example.com", PASSWORD), "disabled");

  updateMembership(member.id, { status: "ACTIVE", role: "ADMIN" });
  assert.equal(updateMembership(admin.id, { role: "MEMBER" }).role, "MEMBER", "another admin remains");
});

test("sessions expire, slide with use and are closed by a password reset", async () => {
  const accounts = service();
  const { account } = await accounts.register({ name: "Ada", email: "ada@example.com", password: PASSWORD });
  accounts.verifyEmail(tokenFromMailbox("ada@example.com", "verify"));

  const start = new Date("2026-12-06T10:00:00Z");
  const token = createSession(account.id, 14, undefined, start);
  assert.ok(resolveSession(token, 14, new Date("2026-12-19T10:00:00Z")), "used before expiry: slides");
  assert.ok(resolveSession(token, 14, new Date("2027-01-01T10:00:00Z")), "still valid 14 days after last use");
  assert.equal(resolveSession(token, 14, new Date("2027-02-01T10:00:00Z")), undefined, "expired");

  const live = createSession(account.id, 14);
  assert.equal(await accounts.requestPasswordReset("ada@example.com"), "dev");
  assert.equal(await accounts.requestPasswordReset("ghost@example.com"), undefined, "same answer, nothing sent");

  await accounts.resetPassword(tokenFromMailbox("ada@example.com", "reset"), "a-brand-new-password");
  assert.equal(resolveSession(live, 14), undefined, "old sessions closed");
  assert.ok(await accounts.login("ada@example.com", "a-brand-new-password"));
});

test("changing the own password needs the current one and keeps only this session", async () => {
  const accounts = service();
  const { account } = await accounts.register({ name: "Ada", email: "ada@example.com", password: PASSWORD });
  accounts.verifyEmail(tokenFromMailbox("ada@example.com", "verify"));
  const mine = createSession(account.id, 14);
  const other = createSession(account.id, 14);

  await rejects(accounts.changePassword(account.id, "wrong-password-1", "another-password-1", mine), "wrong_password");
  const { closedSessions } = await accounts.changePassword(account.id, PASSWORD, "another-password-1", mine);
  assert.ok(closedSessions >= 1);
  assert.ok(resolveSession(mine, 14));
  assert.equal(resolveSession(other, 14), undefined);
  assert.equal(accounts.rename(account.id, "  Ada L.  ").name, "Ada L.");
  assert.equal(getAccount(account.id)?.name, "Ada L.");
  await rejects(accounts.register({ name: "x", email: "bad", password: PASSWORD }), "invalid_email");
  await rejects(accounts.register({ name: "x", email: "a@b.co", password: "short" }), "weak_password");
});

test("in production without an email provider nothing pretends to be sent", async () => {
  const accounts = service({ NODE_ENV: "production" });
  await rejects(accounts.register({ name: "Ada", email: "ada@example.com", password: PASSWORD }), "mail_unavailable");
});
