import type {
  FastifyInstance,
  FastifyRequest,
} from "fastify";

import {
  AccountError,
  countUserSessions,
  listAccounts,
  updateMembership,
  type Account,
  type AccountStatus,
  type Role,
} from "../core/accounts/account-store.js";

import type {
  AccountService,
} from "../core/accounts/account-service.js";

import {
  publicAccount,
  requireAdmin,
  sendKnownError,
} from "./auth-guard.js";

function body(request: FastifyRequest): Record<string, unknown> {
  return (request.body && typeof request.body === "object" ? request.body : {}) as Record<string, unknown>;
}

/** Team management: members, roles, status and invitations (ADMIN only). */
export async function teamRoutes(app: FastifyInstance, accounts: AccountService): Promise<void> {
  const admin = { preHandler: requireAdmin };

  app.get("/api/team", admin, async () => ({
    users: listAccounts().map((account) => ({ ...publicAccount(account), sessions: countUserSessions(account.id) })),
    invitations: accounts.listInvitations(),
  }));

  app.patch("/api/team/users/:id", admin, async (request, reply) => {
    const input = body(request);
    const changes: { role?: Role; status?: AccountStatus } = {};

    if (input.role !== undefined) {
      if (input.role !== "ADMIN" && input.role !== "MEMBER") return reply.code(400).send({ message: "Role must be ADMIN or MEMBER." });
      changes.role = input.role;
    }

    if (input.status !== undefined) {
      if (input.status !== "ACTIVE" && input.status !== "DISABLED") return reply.code(400).send({ message: "Status must be ACTIVE or DISABLED." });
      changes.status = input.status;
    }

    try {
      const updated = updateMembership((request.params as { id: string }).id, changes);
      return { user: { ...publicAccount(updated), sessions: countUserSessions(updated.id) } };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/team/invitations", admin, async (request, reply) => {
    try {
      const { invitation, delivery } = await accounts.invite(request.account as Account, body(request).email, body(request).role);
      return reply.code(201).send({ invitation, delivery });
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/team/invitations/:id/resend", admin, async (request, reply) => {
    try {
      return await accounts.resendInvitation(request.account as Account, (request.params as { id: string }).id);
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.delete("/api/team/invitations/:id", admin, async (request, reply) => {
    try {
      accounts.cancelInvitation((request.params as { id: string }).id);
      return { ok: true };
    } catch (error) {
      if (error instanceof AccountError) return sendKnownError(reply, error);
      throw error;
    }
  });
}
