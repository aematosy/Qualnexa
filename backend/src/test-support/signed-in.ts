import type { FastifyInstance } from "fastify";

import type { Account } from "../core/accounts/account-store.js";
import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

/** Every request comes from this account, for the tests that are not about signing in. */
export function signedIn(app: FastifyInstance, account: Partial<Account> = {}): void {
  app.addHook("onRequest", async (request) => {
    request.account = {
      id: "u1", email: "ada@team.test", name: "Ada", workspace: INITIAL_WORKSPACE, owner: true, role: "ADMIN", status: "ACTIVE",
      verified: true, hasPassword: true, providers: [], createdAt: "2026-12-01T00:00:00.000Z", ...account,
    };
  });
}
