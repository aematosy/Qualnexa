import {
  timingSafeEqual,
} from "node:crypto";

import type {
  FastifyInstance,
} from "fastify";

import type {
  AccountConfig,
  OAuthClientConfig,
} from "../core/accounts/account-config.js";

import {
  AccountError,
  newToken,
  type IdentityProvider,
} from "../core/accounts/account-store.js";

import type {
  AccountService,
  OAuthProfile,
} from "../core/accounts/account-service.js";

import {
  startSession,
} from "./auth-guard.js";

const STATE_COOKIE = "qnx_oauth_state";
const STATE_PATH = "/api/auth/oauth";

interface ProviderSpec {
  authorizeUrl: string;
  scope: string;
  client: (config: AccountConfig) => OAuthClientConfig | undefined;
  /** Exchanges the code and returns the user's profile. */
  profile: (code: string, client: OAuthClientConfig, fetchImpl: typeof fetch) => Promise<OAuthProfile>;
}

async function json<T>(response: Response, what: string): Promise<T> {
  if (!response.ok) throw new AccountError(502, "oauth_failed", `The provider rejected the ${what} request (${response.status}).`);
  return (await response.json()) as T;
}

const PROVIDERS: Record<IdentityProvider, ProviderSpec> = {
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    scope: "openid email profile",
    client: (config) => config.google,
    profile: async (code, client, fetchImpl) => {
      const token = await json<{ access_token?: string }>(await fetchImpl("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: client.redirectUri, grant_type: "authorization_code" }),
      }), "token");

      if (!token.access_token) throw new AccountError(502, "oauth_failed", "Google returned no access token.");

      const info = await json<{ sub?: string; email?: string; email_verified?: boolean | string; name?: string }>(
        await fetchImpl("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token.access_token}` } }),
        "profile",
      );

      if (!info.sub || !info.email) throw new AccountError(502, "oauth_failed", "Google returned an incomplete profile.");
      return { provider: "google", subject: info.sub, email: info.email, emailVerified: info.email_verified === true || info.email_verified === "true", name: info.name };
    },
  },
  github: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    scope: "read:user user:email",
    client: (config) => config.github,
    profile: async (code, client, fetchImpl) => {
      const token = await json<{ access_token?: string }>(await fetchImpl("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: client.clientId, client_secret: client.clientSecret, code, redirect_uri: client.redirectUri }),
      }), "token");

      if (!token.access_token) throw new AccountError(502, "oauth_failed", "GitHub returned no access token.");
      const headers = { Authorization: `Bearer ${token.access_token}`, Accept: "application/vnd.github+json", "User-Agent": "Qualnexa" };
      const user = await json<{ id?: number; name?: string | null; login?: string }>(await fetchImpl("https://api.github.com/user", { headers }), "profile");
      const emails = await json<Array<{ email: string; primary: boolean; verified: boolean }>>(await fetchImpl("https://api.github.com/user/emails", { headers }), "email");
      const primary = emails.find((entry) => entry.primary && entry.verified) ?? emails.find((entry) => entry.verified);

      if (!user.id) throw new AccountError(502, "oauth_failed", "GitHub returned an incomplete profile.");
      return { provider: "github", subject: String(user.id), email: primary?.email ?? "", emailVerified: Boolean(primary), name: user.name ?? user.login };
    },
  },
};

function sameState(expected: string | undefined, actual: string | undefined): boolean {
  if (!expected || !actual) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Sign-in with Google and GitHub, started by the backend: `start` creates a
 * random `state` kept in a short-lived httpOnly cookie and `callback`
 * refuses any response whose `state` does not match it.
 */
export async function oauthRoutes(app: FastifyInstance, accounts: AccountService, fetchImpl: typeof fetch = fetch): Promise<void> {
  const providerOf = (raw: string): IdentityProvider | undefined => (raw === "google" || raw === "github" ? raw : undefined);

  app.get("/api/auth/oauth/:provider/start", async (request, reply) => {
    const provider = providerOf((request.params as { provider: string }).provider);
    const config = await accounts.config();
    const client = provider ? PROVIDERS[provider].client(config) : undefined;

    if (!provider || !client) return reply.code(404).send({ code: "oauth_unavailable", message: "This sign-in method is not configured." });

    const state = newToken();
    reply.setCookie(STATE_COOKIE, state, { path: STATE_PATH, httpOnly: true, sameSite: "lax", secure: config.production, maxAge: 600 });

    const url = new URL(PROVIDERS[provider].authorizeUrl);
    url.search = new URLSearchParams({
      client_id: client.clientId,
      redirect_uri: client.redirectUri,
      scope: PROVIDERS[provider].scope,
      response_type: "code",
      state,
      ...(provider === "google" ? { prompt: "select_account" } : {}),
    }).toString();

    return reply.redirect(url.toString());
  });

  app.get("/api/auth/oauth/:provider/callback", async (request, reply) => {
    const provider = providerOf((request.params as { provider: string }).provider);
    const query = request.query as { code?: string; state?: string; error?: string };
    const config = await accounts.config();
    const fail = (code: string) => reply.redirect(`${config.frontendUrl}/#/login?error=${encodeURIComponent(code)}`);

    const expected = request.cookies[STATE_COOKIE];
    reply.clearCookie(STATE_COOKIE, { path: STATE_PATH });

    if (!provider) return reply.code(404).send({ message: "Not found." });
    if (!sameState(expected, query.state)) return fail("oauth_state");
    if (query.error || !query.code) return fail("oauth_cancelled");

    const client = PROVIDERS[provider].client(config);
    if (!client) return fail("oauth_unavailable");

    try {
      const profile = await PROVIDERS[provider].profile(query.code, client, fetchImpl);
      const account = await accounts.signInWithProvider(profile);
      await startSession(reply, request, account, config);
      return reply.redirect(`${config.frontendUrl}/#/`);
    } catch (error) {
      if (error instanceof AccountError) return fail(error.code);
      request.log.error({ err: error, provider }, "OAuth sign-in failed");
      return fail("oauth_failed");
    }
  });
}
