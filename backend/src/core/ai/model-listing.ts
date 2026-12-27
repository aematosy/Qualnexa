import Anthropic from "@anthropic-ai/sdk";

import {
  createHash,
} from "node:crypto";

import {
  outboundFetch,
} from "../net/outbound-fetch.js";

import {
  listCopilotModels,
} from "../../adapters/ai/copilot-provider.js";

import type {
  AiConfig,
} from "./config.js";

export interface ModelOption {
  id: string;
  label?: string | undefined;
  owner?: string | undefined;
}

export class ModelListingError extends Error {}

const CACHE_MS = 5 * 60_000;
const LIMIT = 1_000;
const cache = new Map<string, { at: number; models: ModelOption[] }>();

async function getJson(fetchImpl: typeof fetch, url: string, headers: Record<string, string>, label: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw new ModelListingError(`Could not reach ${label}: ${error instanceof Error ? error.message : "network error"}.`);
  }
  const body = await response.json().catch(() => undefined) as { error?: { message?: string } | string; message?: string } | undefined;
  if (!response.ok) {
    const detail = typeof body?.error === "string" ? body.error : body?.error?.message ?? body?.message ?? response.statusText;
    throw new ModelListingError(`${label} answered ${response.status}${detail ? `: ${String(detail).slice(0, 300)}` : ""}`);
  }
  return body;
}

/**
 * Models offered by the configured provider: `/models` of OpenAI-compatible
 * APIs, Anthropic's model list, Ollama's local tags or GitHub's catalog.
 */
export async function listProviderModels(
  config: AiConfig,
  options: { fetchImpl?: typeof fetch; anthropic?: () => Pick<Anthropic, "models"> } = {},
): Promise<{ models: ModelOption[]; source: string }> {
  const { entry } = config;
  const fetchImpl = options.fetchImpl ?? outboundFetch;
  const key = createHash("sha256").update([entry.id, config.baseUrl ?? "", config.apiKey ?? ""].join("|")).digest("hex");
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return { models: cached.models, source: entry.models };

  const auth: Record<string, string> = config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {};
  let models: ModelOption[];

  switch (entry.models) {
    case "anthropic-list": {
      if (!config.apiKey && config.ownKeys) throw new ModelListingError("Save your Anthropic API key first.");
      const client = options.anthropic?.() ?? new Anthropic(config.apiKey ? { apiKey: config.apiKey } : {});
      models = [];
      try {
        for await (const model of client.models.list()) {
          models.push({ id: model.id, label: model.display_name });
          if (models.length >= LIMIT) break;
        }
      } catch (error) {
        throw new ModelListingError(`Anthropic: ${error instanceof Error ? error.message : "could not list models"}`);
      }
      break;
    }
    case "copilot":
      if (!config.apiKey) throw new ModelListingError("Add the GitHub token first.");
      models = [{ id: "auto", label: "Copilot chooses" }, ...await listCopilotModels(config.apiKey).catch((error: unknown) => {
        throw new ModelListingError(error instanceof Error ? error.message : "GitHub Copilot did not answer.");
      })];
      break;
    case "ollama": {
      const host = (config.baseUrl ?? "http://127.0.0.1:11434/v1").replace(/\/v1\/?$/, "");
      const body = await getJson(fetchImpl, `${host}/api/tags`, {}, "Ollama") as { models?: Array<{ name?: string; details?: { parameter_size?: string } }> };
      models = (body.models ?? []).flatMap((model) => (model.name ? [{ id: model.name, label: model.details?.parameter_size ? `${model.name} · ${model.details.parameter_size}` : undefined }] : []));
      break;
    }
    case "github-catalog": {
      if (!config.apiKey) throw new ModelListingError("Add the GitHub token first.");
      const body = await getJson(fetchImpl, "https://models.github.ai/catalog/models", { ...auth, "X-GitHub-Api-Version": "2022-11-28" }, "GitHub Models") as Array<{ id?: string; name?: string; publisher?: string }>;
      models = (Array.isArray(body) ? body : []).flatMap((model) => (model.id ? [{ id: model.id, label: model.name, owner: model.publisher }] : []));
      break;
    }
    case "openai-list": {
      if (!config.baseUrl) throw new ModelListingError("Set the base URL first.");
      if (entry.keyRequired && !config.apiKey) throw new ModelListingError(`Add the ${entry.label} API key first.`);
      const body = await getJson(fetchImpl, `${config.baseUrl}/models`, auth, entry.label) as { data?: Array<{ id?: string; name?: string; owned_by?: string }> };
      models = (body.data ?? []).flatMap((model) => (model.id ? [{ id: model.id.replace(/^models\//, ""), label: model.name, owner: model.owned_by }] : []));
      break;
    }
    default:
      throw new ModelListingError(entry.kind === "azure-openai" ? "Azure OpenAI uses your deployment names: type the deployment as the model." : "This provider cannot list its models: type the model name.");
  }

  const unique = [...new Map(models.map((model) => [model.id, model])).values()].sort((left, right) => left.id.localeCompare(right.id)).slice(0, LIMIT);
  cache.set(key, { at: Date.now(), models: unique });
  return { models: unique, source: entry.models };
}

export function clearModelCache(): void {
  cache.clear();
}
