import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import Fastify, {
  type LightMyRequestResponse,
} from "fastify";

import cookie from "@fastify/cookie";

import {
  useTempDatabase,
} from "../test-support/temp-database.js";

import {
  readAccountConfig,
} from "../core/accounts/account-config.js";

import {
  AccountService,
} from "../core/accounts/account-service.js";

import {
  devMailboxMessages,
} from "../core/accounts/mailer.js";

import {
  installAuthGuard,
  redactUrl,
  SESSION_COOKIE,
} from "./auth-guard.js";

import {
  authRoutes,
} from "./auth-routes.js";

import {
  oauthRoutes,
} from "./oauth-routes.js";

import {
  teamRoutes,
} from "./team-routes.js";

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

const PASSWORD = "correct-horse-battery";
const FRONTEND = "http://app.test";

/** A fake Google: token endpoint + userinfo returning `profile`. */
function fakeGoogle(profile: Record<string, unknown>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "at" }), { status: 200 });
    if (url.includes("userinfo")) return new Response(JSON.stringify(profile), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

async function setup(env: NodeJS.ProcessEnv = {}, googleProfile: Record<string, unknown> = {}) {
  current = await useTempDatabase();
  const accounts = new AccountService(() => readAccountConfig({
    FRONTEND_URL: FRONTEND, GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsecret", ...env,
  }));
  const app = Fastify();
  await app.register(cookie);
  installAuthGuard(app, accounts);
  await authRoutes(app, accounts);
  await oauthRoutes(app, accounts, fakeGoogle(googleProfile));
  await teamRoutes(app, accounts);
  app.get("/api/projects", async () => [{ id: "p1" }]);
  return { app, accounts };
}

function sessionOf(response: LightMyRequestResponse): string {
  const value = response.cookies.find((item) => item.name === SESSION_COOKIE)?.value;
  assert.ok(value, "a session cookie is set");
  return value;
}

function tokenFromMailbox(to: string, page: string): string {
  const mail = devMailboxMessages().find((item) => item.to === to && item.text.includes(`/#/auth/${page}?token=`));
  assert.ok(mail);
  return decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)?.[1] ?? "");
}

/** Registers and activates an account; returns its session cookie. */
async function signUp(app: Awaited<ReturnType<typeof setup>>["app"], email: string): Promise<string> {
  const registered = await app.inject({ method: "POST", url: "/api/auth/register", payload: { name: email.split("@")[0], email, password: PASSWORD } });
  assert.equal(registered.statusCode, 201, registered.body);
  assert.equal(registered.json().delivery, "dev");
  assert.ok(!registered.body.includes("token="), "the activation link is never in the response");
  const verified = await app.inject({ method: "POST", url: "/api/auth/verify-email", payload: { token: tokenFromMailbox(email, "verify") } });
  assert.equal(verified.statusCode, 200, verified.body);
  return sessionOf(verified);
}

test("the API answers 401 without a session and works with one", async () => {
  const { app } = await setup();

  const anonymous = await app.inject({ method: "GET", url: "/api/projects" });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.body.includes("p1"), false);

  const providers = await app.inject({ method: "GET", url: "/api/auth/providers" });
  assert.deepEqual(providers.json(), { google: true, github: false, firstAccount: true, openSignup: false, mail: "dev" });

  const session = await signUp(app, "ada@example.com");
  const me = await app.inject({ method: "GET", url: "/api/auth/me", cookies: { [SESSION_COOKIE]: session } });
  assert.equal(me.json().user.role, "ADMIN");
  assert.equal((await app.inject({ method: "GET", url: "/api/projects", cookies: { [SESSION_COOKIE]: session } })).statusCode, 200);

  const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "ada@example.com", password: "wrong-password-1" } });
  assert.equal(login.statusCode, 401);

  await app.inject({ method: "POST", url: "/api/auth/logout", cookies: { [SESSION_COOKIE]: session } });
  assert.equal((await app.inject({ method: "GET", url: "/api/projects", cookies: { [SESSION_COOKIE]: session } })).statusCode, 401, "logout ends the session");
  await app.close();
});

test("state-changing requests from a foreign origin are refused", async () => {
  const { app } = await setup();
  const session = await signUp(app, "ada@example.com");

  const foreign = await app.inject({ method: "PATCH", url: "/api/auth/me", headers: { origin: "https://evil.example" }, cookies: { [SESSION_COOKIE]: session }, payload: { name: "Pwned" } });
  assert.equal(foreign.statusCode, 403);

  const own = await app.inject({ method: "PATCH", url: "/api/auth/me", headers: { origin: FRONTEND }, cookies: { [SESSION_COOKIE]: session }, payload: { name: "Ada L." } });
  assert.equal(own.statusCode, 200);
  assert.equal(own.json().user.name, "Ada L.");
  await app.close();
});

test("members cannot manage the team; admins invite and members join", async () => {
  const { app } = await setup();
  const admin = await signUp(app, "ada@example.com");

  const invited = await app.inject({ method: "POST", url: "/api/team/invitations", cookies: { [SESSION_COOKIE]: admin }, payload: { email: "bo@else.org", role: "MEMBER", shares: true } });
  assert.equal(invited.statusCode, 201, invited.body);

  const token = tokenFromMailbox("bo@else.org", "invite");
  const view = await app.inject({ method: "GET", url: `/api/auth/invitations/${encodeURIComponent(token)}` });
  assert.equal(view.json().email, "bo@else.org");

  const accepted = await app.inject({ method: "POST", url: `/api/auth/invitations/${encodeURIComponent(token)}/accept`, payload: { name: "Bo", password: PASSWORD } });
  assert.equal(accepted.statusCode, 200, accepted.body);
  const member = sessionOf(accepted);

  assert.equal((await app.inject({ method: "GET", url: "/api/team", cookies: { [SESSION_COOKIE]: member } })).statusCode, 403);
  assert.equal((await app.inject({ method: "POST", url: "/api/team/invitations", cookies: { [SESSION_COOKIE]: member }, payload: { email: "x@y.io" } })).statusCode, 403);

  const team = await app.inject({ method: "GET", url: "/api/team", cookies: { [SESSION_COOKIE]: admin } });
  const bo = (team.json().users as Array<{ id: string; email: string }>).find((user) => user.email === "bo@else.org");
  assert.ok(bo);

  const disabled = await app.inject({ method: "PATCH", url: `/api/team/users/${bo.id}`, cookies: { [SESSION_COOKIE]: admin }, payload: { status: "DISABLED" } });
  assert.equal(disabled.statusCode, 200);
  assert.equal((await app.inject({ method: "GET", url: "/api/projects", cookies: { [SESSION_COOKIE]: member } })).statusCode, 401, "a disabled user is signed out");

  const self = (team.json().users as Array<{ id: string; email: string }>).find((user) => user.email === "ada@example.com");
  const lastAdmin = await app.inject({ method: "PATCH", url: `/api/team/users/${self?.id}`, cookies: { [SESSION_COOKIE]: admin }, payload: { role: "MEMBER" } });
  assert.equal(lastAdmin.statusCode, 409);
  await app.close();
});

test("Google sign-in checks the state and creates the session", async () => {
  const { app } = await setup({}, { sub: "g-1", email: "ada@example.com", email_verified: true, name: "Ada" });

  const start = await app.inject({ method: "GET", url: "/api/auth/oauth/google/start" });
  assert.equal(start.statusCode, 302);
  const location = new URL(start.headers.location as string);
  assert.equal(location.host, "accounts.google.com");
  assert.equal(location.searchParams.get("redirect_uri"), `${FRONTEND}/api/auth/oauth/google/callback`);
  assert.ok(!String(start.headers.location).includes("gsecret"), "the secret never leaves the backend");
  const state = location.searchParams.get("state") as string;
  const stateCookie = start.cookies.find((item) => item.name === "qnx_oauth_state");
  assert.equal(stateCookie?.value, state);
  assert.equal(stateCookie?.httpOnly, true);

  const forged = await app.inject({ method: "GET", url: `/api/auth/oauth/google/callback?code=c&state=forged`, cookies: { qnx_oauth_state: state } });
  assert.equal(forged.headers.location, `${FRONTEND}/#/login?error=oauth_state`);
  assert.equal(forged.cookies.some((item) => item.name === SESSION_COOKIE && item.value), false);

  const noCookie = await app.inject({ method: "GET", url: `/api/auth/oauth/google/callback?code=c&state=${state}` });
  assert.equal(noCookie.headers.location, `${FRONTEND}/#/login?error=oauth_state`);

  const ok = await app.inject({ method: "GET", url: `/api/auth/oauth/google/callback?code=c&state=${state}`, cookies: { qnx_oauth_state: state } });
  assert.equal(ok.headers.location, `${FRONTEND}/#/`);
  const me = await app.inject({ method: "GET", url: "/api/auth/me", cookies: { [SESSION_COOKIE]: sessionOf(ok) } });
  assert.equal(me.json().user.role, "ADMIN");
  assert.deepEqual(me.json().user.providers, ["google"]);

  assert.equal((await app.inject({ method: "GET", url: "/api/auth/oauth/github/start" })).statusCode, 404, "GitHub is not configured");
  await app.close();
});

test("Google sign-in of an email without access or unverified is refused", async () => {
  const { app } = await setup({}, { sub: "g-2", email: "eve@other.io", email_verified: false });
  await signUp(app, "ada@example.com");

  const start = await app.inject({ method: "GET", url: "/api/auth/oauth/google/start" });
  const state = new URL(start.headers.location as string).searchParams.get("state") as string;
  const response = await app.inject({ method: "GET", url: `/api/auth/oauth/google/callback?code=c&state=${state}`, cookies: { qnx_oauth_state: state } });
  assert.equal(response.headers.location, `${FRONTEND}/#/login?error=oauth_email`);
  await app.close();
});

test("a provider is connected to the open session only from Qualnexa, and to no other account", async () => {
  const { app } = await setup({}, { sub: "g-1", email: "ada@home.dev", email_verified: true });
  const session = await signUp(app, "ada@example.com");
  const cookies = { [SESSION_COOKIE]: session };
  const url = "/api/auth/me/providers/google";

  assert.equal((await app.inject({ method: "POST", url })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url, cookies, headers: { origin: "https://evil.test" } })).statusCode, 403);

  const begin = async () => {
    const asked = await app.inject({ method: "POST", url, cookies });
    const cookie = asked.cookies.find((item) => item.name === "qnx_oauth_state")?.value ?? "";
    return { back: `/api/auth/oauth/google/callback?code=c&state=${new URL(asked.json().url).searchParams.get("state")}`, cookie };
  };

  const first = await begin();
  const without = await app.inject({ method: "GET", url: first.back, cookies: { qnx_oauth_state: first.cookie } });
  assert.equal(without.headers.location, `${FRONTEND}/#/settings/profile?error=oauth_state`);

  const second = await begin();
  const done = await app.inject({ method: "GET", url: second.back, cookies: { ...cookies, qnx_oauth_state: second.cookie } });
  assert.equal(done.headers.location, `${FRONTEND}/#/settings/profile`);
  const me = async () => (await app.inject({ method: "GET", url: "/api/auth/me", cookies })).json().user.providers;
  assert.deepEqual(await me(), ["google"]);
  assert.equal((await app.inject({ method: "DELETE", url, cookies })).statusCode, 200);
  assert.deepEqual(await me(), []);
  await app.close();
});

test("login attempts are rate limited per email", async () => {
  const { app } = await setup();
  const codes: number[] = [];
  for (let attempt = 0; attempt < 7; attempt += 1) {
    codes.push((await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "ada@example.com", password: "nope-nope-nope" } })).statusCode);
  }
  assert.deepEqual(codes.slice(0, 5), [401, 401, 401, 401, 401]);
  assert.equal(codes[6], 429);
  await app.close();
});

test("one-time tokens in URLs are redacted for the logs", () => {
  assert.equal(redactUrl("/api/auth/invitations/abc_DEF-123"), "/api/auth/invitations/[redacted]");
  assert.equal(redactUrl("/api/auth/invitations/abc_DEF-123/accept"), "/api/auth/invitations/[redacted]/accept");
  assert.equal(redactUrl("/api/auth/oauth/google/callback?code=secret&state=s"), "/api/auth/oauth/google/callback?[redacted]");
  assert.equal(redactUrl("/api/projects?x=1"), "/api/projects?x=1");
});
