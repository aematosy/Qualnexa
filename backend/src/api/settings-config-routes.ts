import {
  DatabaseUnavailableError,
} from "../infrastructure/persistence/database.js";

import {
  z,
} from "zod";

import {
  isHosted,
} from "../config/hosted.js";

import type {
  FastifyInstance,
} from "fastify";

import type {
  AccountService,
} from "../core/accounts/account-service.js";

import {
  deliveryModeOf,
} from "../core/accounts/mailer.js";

import {
  describeSettings,
  effectiveEnv,
  updateSettings,
} from "../core/settings/settings-store.js";

import {
  readProviderConfig,
} from "../core/ai/config.js";

import {
  listProviderModels,
  ModelListingError,
} from "../core/ai/model-listing.js";

import {
  PROVIDERS,
} from "../core/ai/provider-catalog.js";

import {
  AiRequestError,
  type AiService,
} from "../core/ai/ai-service.js";

import {
  requireAdmin,
  sendKnownError,
} from "./auth-guard.js";

import {
  describeStorage,
} from "../config/storage-target.js";

import {
  storageProblem,
} from "../core/storage/storage-keeper.js";

/**
 * Instance configuration editable from Settings (ADMIN only). Secrets are
 * write-only: responses carry whether they are set and their last 4
 * characters, never the value.
 */
export async function settingsConfigRoutes(app: FastifyInstance, accounts: AccountService, ai: AiService): Promise<void> {
  const admin = { preHandler: requireAdmin };

  const snapshot = async () => {
    const config = await accounts.config();
    return {
      settings: await describeSettings(),
      oauth: {
        google: config.google?.redirectUri ?? `${config.publicUrl}/api/auth/oauth/google/callback`,
        github: config.github?.redirectUri ?? `${config.publicUrl}/api/auth/oauth/github/callback`,
      },
      mail: deliveryModeOf(config),
      ai: await ai.status(),
      storage: { ...describeStorage(), problem: storageProblem() },
      publicUrl: config.publicUrl,
      frontendUrl: config.frontendUrl,
    };
  };

  app.get("/api/settings/config", admin, async () => snapshot());

  app.put("/api/settings/config", admin, async (request, reply) => {
    const changes = (request.body as { changes?: unknown } | undefined)?.changes;

    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
      return reply.code(400).send({ message: "Send { changes: { KEY: value | null } }." });
    }

    try {
      await updateSettings(changes as Record<string, unknown>, request.account?.email ?? "unknown");
      request.log.info({ keys: Object.keys(changes), by: request.account?.id }, "settings updated");
      return await snapshot();
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });

  app.get("/api/settings/ai/providers", admin, async () => ({ providers: isHosted() ? PROVIDERS.filter((provider) => provider.external) : PROVIDERS }));

  app.get("/api/settings/ai/models", admin, async (request, reply) => {
    try {
      return await listProviderModels(readProviderConfig(await effectiveEnv(), (request.query as { provider?: string }).provider));
    } catch (error) {
      if (error instanceof ModelListingError) return reply.code(502).send({ message: error.message });
      throw error;
    }
  });

  app.put("/api/settings/ai/models", admin, async (request, reply) => {
    const parsed = z.object({ provider: z.string().max(40), model: z.string().trim().min(1).max(200) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: "Choose a model." });
    try {
      await ai.useModel(parsed.data.provider, parsed.data.model, request.account?.email ?? "unknown");
      return { choices: await ai.choices() };
    } catch (error) {
      if (error instanceof AiRequestError) return reply.code(422).send({ message: error.message });
      return sendKnownError(reply, error);
    }
  });

  app.post("/api/settings/test/ai", admin, async (request, reply) => {
    try {
      return { ok: true, ...(await ai.testConnection((request.body as { provider?: string } | undefined)?.provider)) };
    } catch (error) {
      if (error instanceof DatabaseUnavailableError) throw error;
      const message = error instanceof Error ? error.message : "The provider did not answer.";
      request.log.warn({ provider: (await ai.status()).provider }, "AI connection test failed");
      return reply.code(502).send({ ok: false, message: message.slice(0, 500) });
    }
  });

  app.post("/api/settings/test/email", admin, async (request, reply) => {
    try {
      const delivery = await accounts.sendTestMail(request.account?.email ?? "");
      return { ok: true, delivery, to: request.account?.email, message: delivery === "dev" ? "Saved in the dev mailbox (no Resend key configured)." : `Sent to ${request.account?.email}.` };
    } catch (error) {
      return sendKnownError(reply, error);
    }
  });
}
