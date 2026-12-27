import {
  AiNotConfiguredError,
  type AiProvider,
} from "../../core/ai/model.js";

import type {
  AiConfig,
} from "../../core/ai/config.js";

import {
  AnthropicProvider,
} from "./anthropic-provider.js";

import {
  CopilotProvider,
} from "./copilot-provider.js";

import {
  OpenAiCompatibleProvider,
} from "./openai-compatible-provider.js";

export function createAiProvider(config: AiConfig): AiProvider {
  if (!config.ready || !config.model) {
    throw new AiNotConfiguredError(config.detail);
  }

  const { entry } = config;

  if (entry.kind === "anthropic") {
    return new AnthropicProvider(config.model, config.effort, { apiKey: config.apiKey });
  }

  if (entry.kind === "copilot") {
    return new CopilotProvider(config.model, config.apiKey ?? "");
  }

  const baseUrl = config.baseUrl ?? "";

  return new OpenAiCompatibleProvider(config.provider, config.model, baseUrl, {
    apiKey: config.apiKey,
    structured: entry.structured,
    label: entry.label,
    reasoning: entry.reasoning,
    ...(entry.kind === "azure-openai"
      ? {
          auth: "api-key" as const,
          endpoint: `${baseUrl}/openai/deployments/${encodeURIComponent(config.model)}/chat/completions?api-version=${encodeURIComponent(config.azureApiVersion ?? "")}`,
        }
      : {}),
  });
}
