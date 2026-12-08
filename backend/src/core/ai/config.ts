import {
  existsSync,
} from "node:fs";

import {
  homedir,
} from "node:os";

import {
  join,
} from "node:path";

import type {
  AiProviderId,
} from "./model.js";

import {
  DEFAULT_AZURE_API_VERSION,
  providerEntry,
  type ProviderEntry,
  type StructuredSupport,
} from "./provider-catalog.js";

export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AiConfig {
  provider: AiProviderId;
  model: string | undefined;
  baseUrl: string | undefined;
  effort: AiEffort;
  apiKey: string | undefined;
  /** Catalog entry of the provider (capabilities, protocol). */
  entry: ProviderEntry;
  /** Azure OpenAI only. */
  azureApiVersion?: string | undefined;
  /** True when the provider can be called (credentials and model resolved). */
  ready: boolean;
  /** What is missing when not ready, or how credentials are resolved. */
  detail: string;
}

/** Public view: never includes credentials. */
export interface AiStatus {
  provider: AiProviderId;
  label: string;
  model: string | undefined;
  baseUrl: string | undefined;
  ready: boolean;
  detail: string;
  /** Whether data leaves this machine when the provider is called. */
  external: boolean;
  structured: StructuredSupport;
  tools: "yes" | "model-dependent";
}

const EFFORTS: AiEffort[] = ["low", "medium", "high", "xhigh", "max"];

function anthropicProfileExists(): boolean {
  const configDir = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return existsSync(join(configDir, "anthropic"));
}

/**
 * Reads the AI configuration (Settings + environment): QUALNEXA_AI_PROVIDER
 * (an id of the provider catalog), QUALNEXA_AI_MODEL, QUALNEXA_AI_BASE_URL,
 * QUALNEXA_AI_EFFORT and the key of the chosen provider.
 */
export function readAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const raw = (env.QUALNEXA_AI_PROVIDER ?? "anthropic").trim().toLowerCase() || "anthropic";
  const known = providerEntry(raw);
  const entry = known ?? (providerEntry("anthropic") as ProviderEntry);
  const provider: AiProviderId = entry.id;
  const effortRaw = (env.QUALNEXA_AI_EFFORT ?? "").trim().toLowerCase() as AiEffort;
  const effort: AiEffort = EFFORTS.includes(effortRaw) ? effortRaw : "high";
  const model = env.QUALNEXA_AI_MODEL?.trim() || entry.defaultModel;
  const apiKey = entry.keyEnv ? env[entry.keyEnv]?.trim() || undefined : undefined;
  const base = { provider, model, effort, apiKey, entry };

  if (!known) {
    return { ...base, baseUrl: undefined, ready: false, detail: `Unknown AI provider "${raw}". Choose one in Settings → AI provider.` };
  }

  if (entry.kind === "anthropic") {
    const hasCredential = Boolean(apiKey || env.ANTHROPIC_AUTH_TOKEN?.trim() || anthropicProfileExists());
    return {
      ...base, baseUrl: undefined,
      ready: hasCredential,
      detail: hasCredential
        ? (apiKey ? "Using the Anthropic API key." : "Using the Anthropic credentials of this machine.")
        : "No Anthropic credentials: add the API key in Settings → AI, or run `ant auth login` on the backend machine.",
    };
  }

  const baseUrl = (entry.kind === "azure-openai" ? env.AZURE_OPENAI_ENDPOINT?.trim() : env.QUALNEXA_AI_BASE_URL?.trim() || entry.defaultBaseUrl)?.replace(/\/+$/, "") || undefined;
  const azureApiVersion = entry.kind === "azure-openai" ? env.AZURE_OPENAI_API_VERSION?.trim() || DEFAULT_AZURE_API_VERSION : undefined;
  const missing = [
    !baseUrl ? (entry.kind === "azure-openai" ? "the Azure endpoint" : "the base URL of the server") : null,
    entry.keyRequired && !apiKey ? `the ${entry.label} API key` : null,
    !model ? (entry.kind === "azure-openai" ? "the deployment name (model)" : "the model") : null,
  ].filter(Boolean);

  if (missing.length > 0) {
    return { ...base, baseUrl, azureApiVersion, ready: false, detail: `Set ${missing.join(", ")} in Settings → AI provider.` };
  }

  return {
    ...base, baseUrl, azureApiVersion, ready: true,
    detail: entry.external ? `${entry.label} at ${new URL(baseUrl as string).host}.` : `Local ${entry.label} at ${baseUrl}.`,
  };
}

export function publicStatus(config: AiConfig): AiStatus {
  return {
    provider: config.provider,
    label: config.entry.label,
    model: config.model,
    baseUrl: config.entry.kind === "anthropic" ? undefined : config.baseUrl,
    ready: config.ready,
    detail: config.detail,
    external: config.entry.external,
    structured: config.entry.structured,
    tools: config.entry.tools,
  };
}
