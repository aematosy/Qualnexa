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
  workspaceOf,
} from "./auth-guard.js";

function body(request: FastifyRequest): Record<string, unknown> {
  return (request.body && typeof request.body === "object" ? request.body : {}) as Record<string, unknown>;
}

/** Team management: members, roles, status and invitations (ADMIN only). */
export async function teamRoutes(app: FastifyInstance, accounts: AccountService): Promise<void> {
  const admin = { preHandler: requireAdmin };

  app.get("/api/team", admin, async (request) => ({
    users: await Promise.all((await listAccounts(workspaceOf(request))).map(async (account) => ({ ...publicAccount(account), sessions: await countUserSessions(account.id) }))),
    invitations: await accounts.listInvitations(workspaceOf(request)),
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
      const updated = await updateMembership(workspaceOf(request), (request.params as { id: string }).id, changes);
      await note(request, "MEMBER_CHANGED", `${updated.email}: ${[changes.role?.toLowerCase(), changes.status?.toLowerCase()].filter(Boolean).join(", ")}`);
      return { user: { ...publicAccount(updated), sessions: await countUserSessions(updated.id) } };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/team/invitations", admin, async (request, reply) => {
    try {
      const sent = await accounts.invite(request.account as Account, body(request).email, body(request).role, body(request).shares);
      await note(request, "INVITATION_SENT", `${sent.invitation.email}${sent.invitation.shares ? ", to this space" : ", with their own projects"}`);
      return reply.code(201).header("Cache-Control", "no-store").send(sent);
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/team/invitations/:id/resend", admin, async (request, reply) => {
    try {
      const sent = await accounts.resendInvitation(request.account as Account, (request.params as { id: string }).id);
      return reply.header("Cache-Control", "no-store").send(sent);
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.delete("/api/team/invitations/:id", admin, async (request, reply) => {
    try {
      await accounts.cancelInvitation(workspaceOf(request), (request.params as { id: string }).id);
      await note(request, "INVITATION_CANCELLED");
      return { ok: true };
    } catch (error) {
      if (error instanceof AccountError) return sendKnownError(reply, error);
      throw error;
    }
  });
}
