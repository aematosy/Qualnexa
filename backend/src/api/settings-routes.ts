import { INITIAL_WORKSPACE } from "../core/workspaces/workspace.js";

import type {
  FastifyInstance,
} from "fastify";

import {
  constants,
  readFileSync,
} from "node:fs";

import {
  access,
  stat,
} from "node:fs/promises";

import {
  isHosted,
} from "../config/hosted.js";

import {
  backupStatus,
} from "../core/storage/backup.js";

import {
  MAX_INGEST_BYTES,
  MAX_INGEST_FILES,
  MAX_INGEST_PER_MINUTE,
} from "./ingest-routes.js";

import {
  dataDirectory,
} from "../config/data-dir.js";

import {
  readAccountConfig,
} from "../core/accounts/account-config.js";

import {
  DEFAULT_TIMEOUT_MS,
  KILL_ESCALATION_MS,
  maxConcurrentExecutions,
} from "../core/execution/execution-limits.js";

import {
  MAX_UPLOAD_FILE_COUNT,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "../config/upload-limits.js";

import {
  describeStorage,
} from "../config/storage-target.js";

import {
  getAllowedRoots,
  isUnrestricted,
} from "../config/allowed-roots.js";

import {
  runDoctor,
} from "../environment/doctor-service.js";

import {
  installationEnv,
} from "../core/settings/settings-store.js";

const { version: VERSION } =
  JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { version: string };

async function storageIsWritable(): Promise<boolean> {
  try {
    await access(dataDirectory(), constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function maskClientId(
  value: string,
): string {

  if (value.length <= 8) {
    return "*".repeat(value.length);
  }

  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

async function readAuthProviders() {
  const env = await installationEnv();
  return {
    google: {
      enabled: Boolean(
        env.GOOGLE_CLIENT_ID?.trim(),
      ),
      clientIdMasked: env.GOOGLE_CLIENT_ID?.trim()
        ? maskClientId(
            env.GOOGLE_CLIENT_ID.trim(),
          )
        : null,
      redirectUri: env.GOOGLE_REDIRECT_URI?.trim() ?? null,
      status: env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
        ? "Configured"
        : "Not configured",
    },
    github: {
      enabled: Boolean(
        env.GITHUB_CLIENT_ID?.trim(),
      ),
      clientIdMasked: env.GITHUB_CLIENT_ID?.trim()
        ? maskClientId(
            env.GITHUB_CLIENT_ID.trim(),
          )
        : null,
      redirectUri: env.GITHUB_REDIRECT_URI?.trim() ?? null,
      status: env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim()
        ? "Configured"
        : "Not configured",
    },
    email: {
      provider: "Resend",
      fromAddress: env.EMAIL_FROM?.trim() ?? null,
      status: env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()
        ? "Configured"
        : "Not configured",
    },
    local: {
      enabled: true,
      status: "Configured",
    },
  };
}

/** Nothing about the machine: whoever is invited has no use for it. */
async function hostedSummary(owner: boolean) {
  const config = await readAccountConfig();
  return {
    hosted: true,
    general: {
      workspaceName: "Qualnexa",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      language: "en-US",
      frontendUrl: config.frontendUrl,
      version: VERSION,
    },
    ingestion: {
      maxBytes: MAX_INGEST_BYTES,
      maxFiles: MAX_INGEST_FILES,
      maxPerMinute: MAX_INGEST_PER_MINUTE,
    },
    // Of the installation: only for whoever looks after it.
    ...(owner ? { storage: describeStorage().kind, backup: backupStatus() } : {}),
  };
}

export async function settingsRoutes(
  app: FastifyInstance,
): Promise<void> {

  app.get(
    "/api/settings/summary",
    async (request, reply) => {
      if (isHosted()) return hostedSummary(request.account?.owner === true);
      // What follows tells about this computer.
      if (request.account && request.account.workspace !== INITIAL_WORKSPACE) return reply.code(403).send({ message: "Only the space of whoever installed this Qualnexa sees its computer." });

      const allowedRoots = getAllowedRoots();
      const doctor = await runDoctor();
      const backendUrl = `http://${process.env.HOST ?? "127.0.0.1"}:${process.env.PORT ?? "8080"}`;
      const frontendUrl = process.env.FRONTEND_URL ?? "http://127.0.0.1:5173";

      const validatedRoots = await Promise.all(
        allowedRoots.map(
          async (root) => {
            try {
              await stat(root);
              return {
                path: root,
                exists: true,
              };
            } catch {
              return {
                path: root,
                exists: false,
              };
            }
          },
        ),
      );

      return {
        general: {
          workspaceName: "Qualnexa",
          description: "Framework-agnostic automation execution workspace",
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          language: "en-US",
          dateTimeFormat: "MMM d, yyyy h:mm a",
          frontendUrl,
          backendUrl,
          backendStatus: "Connected",
          version: VERSION,
        },
        profile: {
          sessionDurationMinutes: (await readAccountConfig()).sessionDays * 24 * 60,
          emailVerificationRequired: true,
        },
        integrations: await readAuthProviders(),
        execution: {
          defaultTimeoutMinutes: DEFAULT_TIMEOUT_MS / 60_000,
          processKillGracePeriodSeconds: KILL_ESCALATION_MS / 1000,
          maximumConcurrentExecutions: maxConcurrentExecutions(),
          maximumConcurrentPerProject: 1,
          retryPolicy: {
            enabled: false,
            maxRetries: 0,
            onlyTechnicalFailures: true,
          },
        },
        projectAccess: {
          allowedRoots: validatedRoots,
          unrestricted: isUnrestricted(),
        },
        storage: {
          uploadDirectory: "system temporary directory",
          maxUploadZipBytes: MAX_UPLOAD_FILE_SIZE_BYTES,
          maxUploadFileCount: MAX_UPLOAD_FILE_COUNT,
          files: describeStorage(),
        },
        runtimes: doctor,
        appearance: {
          supportedModes: [
            "light",
            "dark",
            "system",
          ],
          defaultMode: "system",
        },
        diagnostics: {
          backendStatus: "UP",
          filesystemPermissions: isUnrestricted()
            ? "UNRESTRICTED"
            : "RESTRICTED",
          storageAccess: await storageIsWritable()
            ? "AVAILABLE"
            : "NOT_WRITABLE",
          runtimeCheckGeneratedAt: doctor.generatedAt,
        },
      };
    },
  );
}
