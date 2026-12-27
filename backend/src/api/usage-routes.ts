import type { FastifyInstance } from "fastify";

import { limitsOf, usageOf } from "../core/workspaces/limits.js";
import { workspaceOf } from "./auth-guard.js";

/** What a space uses, and how much it may. `limits` is null for the one that has none. */
export async function usageRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/usage", async (request) => {
    const workspace = workspaceOf(request);
    return { usage: await usageOf(workspace), limits: await limitsOf(workspace) ?? null };
  });
}
