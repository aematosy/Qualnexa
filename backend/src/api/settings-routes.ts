import type {
  FastifyInstance,
} from "fastify";

import {
  stat,
} from "node:fs/promises";

import {
  MAX_UPLOAD_FILE_COUNT,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "../config/upload-limits.js";

import {
  artifactsRoot,
} from "../config/artifacts-dir.js";

import {
  getAllowedRoots,
  isUnrestricted,
} from "../config/allowed-roots.js";

import {
  runDoctor,
} from "../environment/doctor-service.js";

import {
  effectiveEnv,
} from "../core/settings/settings-store.js";

function maskClientId(
  value: string,
): string {

  if (value.length <= 8) {
    return "*".repeat(value.length);
  }

  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

function readAuthProviders() {
  const env = effectiveEnv();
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

export async function settingsRoutes(
  app: FastifyInstance,
): Promise<void> {

  app.get(
    "/api/settings/summary",
    async () => {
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
          version: "0.1.0",
        },
        profile: {
          sessionDurationMinutes: 15,
          emailVerificationRequired: true,
        },
        integrations: readAuthProviders(),
        execution: {
          defaultTimeoutMinutes: 30,
          processKillGracePeriodSeconds: 5,
          maximumConcurrentExecutions: 1,
          maximumConcurrentProjects: 1,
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
          artifactDirectory: artifactsRoot(),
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
          storageAccess: "AVAILABLE",
          runtimeCheckGeneratedAt: doctor.generatedAt,
        },
      };
    },
  );
}
