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
  OpenAiCompatibleProvider,
} from "./openai-compatible-provider.js";

export function createAiProvider(config: AiConfig): AiProvider {
  if (!config.ready || !config.model) {
    throw new AiNotConfiguredError(config.detail);
  }

  if (config.provider === "anthropic") {
    return new AnthropicProvider(config.model, config.effort, { apiKey: config.apiKey });
  }

  return new OpenAiCompatibleProvider(config.provider, config.model, config.baseUrl ?? "", { apiKey: config.apiKey });
}
