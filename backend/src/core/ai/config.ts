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
  PROVIDERS,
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
  /** Never with the credentials that the server has: they are of someone else. */
  ownKeys: boolean;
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
  const ownKeys = env.QUALNEXA_AI_OWN_KEYS === "true";
  const base = { provider, model, effort, apiKey, entry, ownKeys };

  if (!known) {
    return { ...base, baseUrl: undefined, ready: false, detail: `Unknown AI provider "${raw}". Choose one in Settings → AI provider.` };
  }

  if (entry.kind === "anthropic") {
    // The credentials of the server are of whoever installed it.
    const hasCredential = Boolean(apiKey || (!ownKeys && (env.ANTHROPIC_AUTH_TOKEN?.trim() || anthropicProfileExists())));
    return {
      ...base, baseUrl: undefined,
      ready: hasCredential,
      detail: hasCredential
        ? (apiKey ? "Using the Anthropic API key." : "Using the Anthropic credentials of this machine.")
        : "No Anthropic credentials: add the API key in Settings → AI.",
    };
  }

  if (entry.kind === "copilot") {
    return { ...base, baseUrl: undefined, ready: Boolean(apiKey), detail: apiKey ? "Using your GitHub Copilot plan." : "Set the GitHub token in Settings → AI provider." };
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

/** `provider=model` pairs of the AIs of the chat that are not the main one. */
export function modelsByProvider(env: NodeJS.ProcessEnv): Map<string, string> {
  return new Map((env.QUALNEXA_AI_MODELS ?? "").split(",").flatMap((pair) => {
    const at = pair.indexOf("=");
    return at > 0 ? [[pair.slice(0, at).trim(), pair.slice(at + 1).trim()] as const] : [];
  }));
}

/** The configuration of one provider: the main one, or another with its own key and model. */
export function readProviderConfig(env: NodeJS.ProcessEnv, provider?: string): AiConfig {
  const main = readAiConfig(env);
  if (!provider || provider === main.provider) return main;
  return readAiConfig({ ...env, QUALNEXA_AI_PROVIDER: provider, QUALNEXA_AI_MODEL: modelsByProvider(env).get(provider), QUALNEXA_AI_BASE_URL: undefined });
}

/** An AI that can be chosen in the chat. */
export interface AiChoice { provider: AiProviderId; label: string; model: string; main: boolean; external: boolean }

export function aiChoices(env: NodeJS.ProcessEnv): AiChoice[] {
  const main = readAiConfig(env).provider;
  return PROVIDERS.flatMap((entry) => {
    const config = readProviderConfig(env, entry.id);
    // Without a key of its own, only the main one was chosen by somebody.
    if (!config.ready || !config.model || (entry.id !== main && !config.apiKey)) return [];
    return [{ provider: entry.id, label: entry.label, model: config.model, main: entry.id === main, external: entry.external }];
  }).sort((left, right) => Number(right.main) - Number(left.main));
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
