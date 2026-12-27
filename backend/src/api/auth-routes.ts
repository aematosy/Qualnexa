import {
  note,
} from "./security-routes.js";

import type {
  FastifyInstance,
  FastifyRequest,
} from "fastify";

import {
  AccountError,
  countUserSessions,
  findAccountByEmail,
  revokeSession,
  revokeUserSessions,
} from "../core/accounts/account-store.js";

import type {
  AccountService,
} from "../core/accounts/account-service.js";

import {
  deliveryModeOf,
  devMailboxMessages,
  type DeliveryMode,
} from "../core/accounts/mailer.js";

import {
  clientIp,
} from "./hosted-guard.js";

import {
  clearSession,
  publicAccount,
  sendKnownError,
  startSession,
} from "./auth-guard.js";

const WINDOW_MS = 15 * 60 * 1000;

/** In-memory attempt counter (one backend instance). */
export class RateLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly max: number, private readonly windowMs = WINDOW_MS) {}

  allow(key: string, now = Date.now()): boolean {
    const current = this.attempts.get(key);

    if (!current || current.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.attempts.size > 10_000) this.prune(now);
      return true;
    }

    current.count += 1;
    return current.count <= this.max;
  }

  private prune(now: number): void {
    for (const [key, value] of this.attempts) if (value.resetAt <= now) this.attempts.delete(key);
  }
}

function body(request: FastifyRequest): Record<string, unknown> {
  return (request.body && typeof request.body === "object" ? request.body : {}) as Record<string, unknown>;
}

function emailKey(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function deliveryMessage(mode: DeliveryMode | undefined, sent: string): string {
  return mode === "dev" ? `${sent} (development: open the dev mailbox).` : `${sent}.`;
}

export async function authRoutes(app: FastifyInstance, accounts: AccountService): Promise<void> {
  const perEmail = new RateLimiter(5);
  const perIp = new RateLimiter(40);

  const limited = (request: FastifyRequest, scope: string, email?: unknown): boolean =>
    !perIp.allow(`${scope}:${clientIp(request)}`) || (email !== undefined && !perEmail.allow(`${scope}:${emailKey(email)}`));

  const tooMany = { code: "rate_limited", message: "Too many attempts. Try again in 15 minutes." };

  app.get("/api/auth/providers", async () => {
    const config = await accounts.config();
    return {
      google: Boolean(config.google),
      github: Boolean(config.github),
      firstAccount: await accounts.isFirstAccount(),
      openSignup: config.openSignup,
      mail: deliveryModeOf(config),
    };
  });

  app.get("/api/auth/me", async (request, reply) => {
    if (!request.account) return reply.code(401).send({ code: "unauthenticated", message: "Not signed in." });
    return { user: publicAccount(request.account), sessions: await countUserSessions(request.account.id) };
  });

  app.patch("/api/auth/me", async (request, reply) => {
    if (!request.account) return reply.code(401).send({ code: "unauthenticated", message: "Not signed in." });
    try {
      return { user: publicAccount(await accounts.rename(request.account.id, body(request).name)) };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/me/password", async (request, reply) => {
    if (!request.account) return reply.code(401).send({ code: "unauthenticated", message: "Not signed in." });
    if (limited(request, "password", request.account.email)) return reply.code(429).send(tooMany);
    try {
      const { closedSessions } = await accounts.changePassword(request.account.id, body(request).current, body(request).password, request.sessionToken);
      await note(request, "PASSWORD_CHANGED");
      return { message: "Password updated.", closedSessions };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/me/sessions/revoke-others", async (request, reply) => {
    if (!request.account) return reply.code(401).send({ code: "unauthenticated", message: "Not signed in." });
    return { closedSessions: await revokeUserSessions(request.account.id, request.sessionToken) };
  });

  app.post("/api/auth/register", async (request, reply) => {
    const input = body(request);
    if (limited(request, "register", input.email)) return reply.code(429).send(tooMany);
    try {
      const { account, delivery } = await accounts.register(input);
      return reply.code(201).send({
        user: { email: account.email, name: account.name },
        verificationRequired: true,
        delivery,
        message: deliveryMessage(delivery, "Check your inbox to activate your account"),
      });
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/login", async (request, reply) => {
    const input = body(request);
    if (limited(request, "login", input.email)) return reply.code(429).send(tooMany);
    try {
      const account = await accounts.login(input.email, input.password);
      await startSession(reply, request, account, await accounts.config(), "password");
      return { user: publicAccount(account) };
    } catch (error) {
      if (error instanceof AccountError) await note(request, "SIGN_IN_FAILED", `password, ${error.code}`, await findAccountByEmail(emailKey(input.email)) ?? null);
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/logout", async (request, reply) => {
    if (request.sessionToken) await revokeSession(request.sessionToken);
    clearSession(reply);
    return { ok: true };
  });

  app.post("/api/auth/verify-email", async (request, reply) => {
    try {
      const account = await accounts.verifyEmail(body(request).token);
      await startSession(reply, request, account, await accounts.config(), "activation link");
      return { user: publicAccount(account) };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/resend-verification", async (request, reply) => {
    const input = body(request);
    if (limited(request, "resend", input.email)) return reply.code(429).send(tooMany);
    try {
      const delivery = await accounts.resendVerification(input.email);
      return { message: deliveryMessage(delivery, "If the account is pending activation, a new link was sent") };
    } catch (error) {
      if (error instanceof AccountError && error.statusCode >= 500) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/password-reset", async (request, reply) => {
    const input = body(request);
    if (limited(request, "reset", input.email)) return reply.code(429).send(tooMany);
    let delivery: DeliveryMode | undefined;
    try {
      delivery = await accounts.requestPasswordReset(input.email);
    } catch (error) {
      // Same answer either way: the reason is only logged.
      request.log.warn({ code: error instanceof AccountError ? error.code : "error" }, "password reset email not sent");
    }
    return { message: deliveryMessage(delivery, "If an account with a password exists for that email, a reset link was sent") };
  });

  app.post("/api/auth/password-reset/confirm", async (request, reply) => {
    try {
      const account = await accounts.resetPassword(body(request).token, body(request).password);
      await startSession(reply, request, account, await accounts.config(), "password reset");
      await note(request, "PASSWORD_CHANGED", "with a reset link", account);
      return { user: publicAccount(account) };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.get("/api/auth/invitations/:token", async (request, reply) => {
    try {
      const view = await accounts.invitation((request.params as { token: string }).token);
      return { email: view.email, role: view.role, shares: view.shares, invitedBy: view.invitedBy, expiresAt: view.expiresAt };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/auth/invitations/:token/accept", async (request, reply) => {
    try {
      const account = await accounts.acceptInvitation((request.params as { token: string }).token, body(request).name, body(request).password);
      await startSession(reply, request, account, await accounts.config(), "invitation");
      return { user: publicAccount(account) };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.get("/api/auth/dev-mailbox", async (_request, reply) => {
    if ((await accounts.config()).production) return reply.code(404).send({ message: "Not found." });
    return devMailboxMessages();
  });
}
