import assert from "node:assert/strict";
import { test } from "node:test";

import { authPageFromHash, landingCtas, isAppLink,
  resolvePublicView } from "./public-route.ts";

test("a fresh visit without a session shows the landing page", () => {
  assert.deepEqual(resolvePublicView("", false, false), { view: "landing" });
  assert.deepEqual(resolvePublicView("#/", false, false), { view: "landing" });
});

test("with a session the root and the login links open the app", () => {
  assert.deepEqual(resolvePublicView("#/", true, false), { view: "app" });
  assert.deepEqual(resolvePublicView("#/login", true, false), { view: "app" });
  assert.deepEqual(resolvePublicView("#/signup", true, false), { view: "app" });
});

test("#/login and #/signup open the form in the right mode", () => {
  assert.deepEqual(resolvePublicView("#/login", false, false), { view: "auth", page: { kind: "form", error: undefined, mode: "signin" } });
  assert.deepEqual(resolvePublicView("#/login?error=oauth_state", false, false), { view: "auth", page: { kind: "form", error: "oauth_state", mode: "signin" } });
  assert.deepEqual(resolvePublicView("#/signup", false, false), { view: "auth", page: { kind: "form", mode: "signup" } });
});

test("links from emails work with or without a session; the mailbox too", () => {
  for (const session of [false, true]) {
    assert.deepEqual(resolvePublicView("#/auth/verify?token=abc", session, false), { view: "auth", page: { kind: "verify", token: "abc" } });
    assert.deepEqual(resolvePublicView("#/auth/invite?token=t", session, false), { view: "auth", page: { kind: "invite", token: "t" } });
    assert.deepEqual(resolvePublicView("#/auth/reset?token=r", session, false), { view: "auth", page: { kind: "reset", token: "r" } });
    assert.deepEqual(resolvePublicView("#/auth/mailbox", session, false), { view: "mailbox" });
  }
});

test("a session lost while in use goes to the sign-in form, not the landing", () => {
  assert.deepEqual(resolvePublicView("#/", false, true), { view: "auth", page: { kind: "form", mode: "signin" } });
  assert.deepEqual(resolvePublicView("#/signup", false, true), { view: "auth", page: { kind: "form", mode: "signup" } });
});

test("unknown hashes are not auth pages", () => {
  assert.equal(authPageFromHash("#/settings"), undefined);
  assert.equal(authPageFromHash(""), undefined);
});

test("calls to action follow the registration policy", () => {
  const first = landingCtas({ firstAccount: true, openSignup: false });
  assert.equal(first.primary.label, "Set up your workspace");
  assert.equal(first.primary.href, "#/signup");
  assert.equal(first.secondary, undefined);

  const open = landingCtas({ firstAccount: false, openSignup: true });
  assert.equal(open.primary.label, "Create account");
  assert.equal(open.secondary?.href, "#/login");
  assert.equal(open.note, undefined);

  const invite = landingCtas({ firstAccount: false, openSignup: false });
  assert.equal(invite.primary.label, "Sign in");
  assert.equal(invite.primary.href, "#/login");
  assert.equal(invite.secondary, undefined);
  assert.match(invite.note ?? "", /Invitation only/);

  for (const unavailable of [null, undefined]) {
    assert.equal(landingCtas(unavailable).primary.label, "Sign in");
  }
});

test("a link to a screen asks for the session instead of showing the landing", () => {
  assert.deepEqual(resolvePublicView("#/reports/abc", false, false), { view: "auth", page: { kind: "form", mode: "signin" } });
  assert.deepEqual(resolvePublicView("#/reports/abc", true, false), { view: "app" });
  assert.equal(isAppLink("#/projects"), true);
  for (const hash of ["", "#", "#/", "#/login", "#/signup", "#/login?error=oauth_state", "#/auth/verify?token=x", "#/auth/mailbox", "#features"]) assert.equal(isAppLink(hash), false, hash);
});

test("published for a team, a fresh visit goes straight to the form", () => {
  assert.deepEqual(resolvePublicView("", false, false, true), { view: "auth", page: { kind: "form" } });
  assert.deepEqual(resolvePublicView("", true, false, true), { view: "app" });
});
