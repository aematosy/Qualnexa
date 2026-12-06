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

export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AiConfig {
  provider: AiProviderId;
  model: string | undefined;
  baseUrl: string | undefined;
  effort: AiEffort;
  apiKey: string | undefined;
  /** True when the provider can be called (credentials and model resolved). */
  ready: boolean;
  /** What is missing when not ready, or how credentials are resolved. */
  detail: string;
}

/** Public view: never includes credentials. */
export interface AiStatus {
  provider: AiProviderId;
  model: string | undefined;
  baseUrl: string | undefined;
  ready: boolean;
  detail: string;
  /** Whether data leaves this machine when the provider is called. */
  external: boolean;
}

const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
const EFFORTS: AiEffort[] = ["low", "medium", "high", "xhigh", "max"];

function anthropicProfileExists(): boolean {
  const configDir = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return existsSync(join(configDir, "anthropic"));
}

/**
 * Reads the AI configuration from environment variables:
 * QUALNEXA_AI_PROVIDER (anthropic | openai | ollama), QUALNEXA_AI_MODEL,
 * QUALNEXA_AI_BASE_URL, QUALNEXA_AI_EFFORT; credentials from
 * ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / `ant auth login` or OPENAI_API_KEY.
 */
export function readAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const raw = (env.QUALNEXA_AI_PROVIDER ?? "anthropic").trim().toLowerCase();
  const provider: AiProviderId = raw === "openai" || raw === "ollama" ? raw : "anthropic";
  const effortRaw = (env.QUALNEXA_AI_EFFORT ?? "").trim().toLowerCase() as AiEffort;
  const effort: AiEffort = EFFORTS.includes(effortRaw) ? effortRaw : "high";
  const model = env.QUALNEXA_AI_MODEL?.trim() || (provider === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : undefined);
  const baseUrl = env.QUALNEXA_AI_BASE_URL?.trim() || (provider === "ollama" ? "http://127.0.0.1:11434/v1" : provider === "openai" ? "https://api.openai.com/v1" : undefined);

  if (provider === "anthropic") {
    const apiKey = env.ANTHROPIC_API_KEY?.trim() || undefined;
    const hasCredential = Boolean(apiKey || env.ANTHROPIC_AUTH_TOKEN?.trim() || anthropicProfileExists());

    return {
      provider, model, baseUrl, effort, apiKey,
      ready: hasCredential,
      detail: hasCredential
        ? (apiKey ? "Using ANTHROPIC_API_KEY." : "Using the Anthropic credentials of this machine.")
        : "No Anthropic credentials: run `ant auth login` or set ANTHROPIC_API_KEY for the backend, then restart it.",
    };
  }

  if (!model) {
    return {
      provider, model, baseUrl, effort, apiKey: undefined, ready: false,
      detail: `Set QUALNEXA_AI_MODEL to a ${provider === "ollama" ? "local Ollama model (e.g. one listed by `ollama list`)" : "OpenAI model"}.`,
    };
  }

  if (provider === "openai") {
    const apiKey = env.OPENAI_API_KEY?.trim() || undefined;
    return {
      provider, model, baseUrl, effort, apiKey,
      ready: Boolean(apiKey),
      detail: apiKey ? "Using OPENAI_API_KEY." : "Set OPENAI_API_KEY for the backend, then restart it.",
    };
  }

  return { provider, model, baseUrl, effort, apiKey: undefined, ready: true, detail: `Local Ollama at ${baseUrl}.` };
}

export function publicStatus(config: AiConfig): AiStatus {
  return {
    provider: config.provider,
    model: config.model,
    baseUrl: config.provider === "anthropic" ? undefined : config.baseUrl,
    ready: config.ready,
    detail: config.detail,
    external: config.provider !== "ollama",
  };
}
