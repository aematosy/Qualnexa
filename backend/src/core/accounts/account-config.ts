import {
  isHosted,
} from "../../config/hosted.js";

import {
  installationEnv,
} from "../settings/settings-store.js";

export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface AccountConfig {
  production: boolean;
  /** Where users open Qualnexa; links in emails point here. */
  frontendUrl: string;
  /** Public base URL of the backend (OAuth callbacks). Defaults to the frontend URL (proxy). */
  publicUrl: string;
  adminEmails: string[];
  allowedDomains: string[];
  openSignup: boolean;
  sessionDays: number;
  google?: OAuthClientConfig | undefined;
  github?: OAuthClientConfig | undefined;
  mail: { apiKey?: string | undefined; from?: string | undefined };
}

function list(value: string | undefined): string[] {
  return (value ?? "").toLowerCase().split(/[\s,;]+/).map((item) => item.replace(/^@/, "")).filter(Boolean);
}

function trimUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

/** Reads the account configuration (UI settings + environment) at the time of the call. */
export async function readAccountConfig(given?: NodeJS.ProcessEnv): Promise<AccountConfig> {
  const env = given ?? await installationEnv();
  const frontendUrl = trimUrl(env.FRONTEND_URL?.trim() || "http://127.0.0.1:5173");
  const publicUrl = trimUrl(env.QUALNEXA_PUBLIC_URL?.trim() || frontendUrl);
  const days = Number(env.QUALNEXA_SESSION_DAYS);

  const client = (provider: "GOOGLE" | "GITHUB"): OAuthClientConfig | undefined => {
    const clientId = env[`${provider}_CLIENT_ID`]?.trim();
    const clientSecret = env[`${provider}_CLIENT_SECRET`]?.trim();
    if (!clientId || !clientSecret) return undefined;
    return {
      clientId,
      clientSecret,
      redirectUri: env[`${provider}_REDIRECT_URI`]?.trim() || `${publicUrl}/api/auth/oauth/${provider.toLowerCase()}/callback`,
    };
  };

  return {
    production: env.NODE_ENV === "production" || isHosted(env),
    frontendUrl,
    publicUrl,
    adminEmails: list(env.QUALNEXA_ADMIN_EMAILS),
    allowedDomains: list(env.QUALNEXA_ALLOWED_DOMAINS),
    openSignup: env.QUALNEXA_OPEN_SIGNUP?.trim().toLowerCase() === "true",
    sessionDays: Number.isInteger(days) && days >= 1 && days <= 90 ? days : 14,
    google: client("GOOGLE"),
    github: client("GITHUB"),
    mail: { apiKey: env.RESEND_API_KEY?.trim() || undefined, from: env.EMAIL_FROM?.trim() || undefined },
  };
}
