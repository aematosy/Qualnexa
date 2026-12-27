import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  readAiConfig,
  publicStatus,
} from "./config.js";

import {
  createAiProvider,
} from "../../adapters/ai/provider-factory.js";

import {
  OpenAiCompatibleProvider,
} from "../../adapters/ai/openai-compatible-provider.js";

import {
  clearModelCache,
  listProviderModels,
  ModelListingError,
} from "./model-listing.js";

import {
  PROVIDERS,
} from "./provider-catalog.js";

type Call = { url: string; init: RequestInit; body: Record<string, unknown> };

function fakeFetch(responses: Array<{ status?: number; body: unknown }>, calls: Call[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {}, body: init?.body ? JSON.parse(String(init.body)) : {} });
    const next = responses.shift() ?? { body: {} };
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}

const answer = (text: string) => ({ model: "m", choices: [{ finish_reason: "stop", message: { content: text } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });

test("every catalog entry resolves: key required, base URL, defaults and capabilities", () => {
  assert.ok(PROVIDERS.length >= 13);
  for (const entry of PROVIDERS) {
    const config = readAiConfig({ QUALNEXA_AI_PROVIDER: entry.id });
    assert.equal(config.provider, entry.id);
    if (entry.kind !== "anthropic") {
      assert.equal(config.ready, false, `${entry.id} needs a model (and key/URL)`);
      assert.match(config.detail, /Settings → AI provider/);
    }
  }

  const gemini = readAiConfig({ QUALNEXA_AI_PROVIDER: "gemini", QUALNEXA_AI_MODEL: "gemini-2.5-flash", GEMINI_API_KEY: "g-key" });
  assert.equal(gemini.ready, true);
  assert.equal(gemini.baseUrl, "https://generativelanguage.googleapis.com/v1beta/openai");
  const status = publicStatus(gemini);
  assert.equal(status.label, "Google Gemini");
  assert.equal(status.external, true);
  assert.ok(!JSON.stringify(status).includes("g-key"));

  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "gemini", QUALNEXA_AI_MODEL: "x" }).ready, false, "Gemini without key");
  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "ollama", QUALNEXA_AI_MODEL: "qwen3:14b" }).ready, true, "local without key");
  assert.equal(publicStatus(readAiConfig({ QUALNEXA_AI_PROVIDER: "ollama", QUALNEXA_AI_MODEL: "q" })).external, false);
  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "openai-compatible", QUALNEXA_AI_MODEL: "x" }).ready, false, "custom needs a base URL");
  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "openai-compatible", QUALNEXA_AI_MODEL: "x", QUALNEXA_AI_BASE_URL: "https://llm.internal/v1" }).ready, true);
  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "copilot" }).ready, false);
  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "copilot", QUALNEXA_COPILOT_TOKEN: "github_pat_x" }).model, "auto");
  assert.match(readAiConfig({ QUALNEXA_AI_PROVIDER: "nothing" }).detail, /Unknown AI provider/);
  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "openai", QUALNEXA_AI_MODEL: "gpt-4.1", OPENAI_API_KEY: "k" }).ready, true, "existing configurations keep working");
});

test("JSON mode providers get the schema in the instructions; JSON Schema rejection falls back once", async () => {
  const schema = { type: "object", properties: { verdict: { type: "string" } }, required: ["verdict"] };

  const calls: Call[] = [];
  const groq = new OpenAiCompatibleProvider("groq", "llama", "https://api.groq.com/openai/v1", { apiKey: "k", structured: "json_object", fetch: fakeFetch([{ body: answer("{\"verdict\":\"ok\"}") }], calls), label: "Groq" });
  await groq.complete({ system: "Triage.", messages: [{ role: "user", content: [{ type: "text", text: "go" }] }], responseSchema: schema });
  assert.deepEqual(calls[0]?.body.response_format, { type: "json_object" });
  assert.match(JSON.stringify(calls[0]?.body.messages), /follows this JSON Schema/);
  assert.equal((calls[0]?.init.headers as Record<string, string>).Authorization, "Bearer k");

  const retried: Call[] = [];
  const router = new OpenAiCompatibleProvider("openrouter", "some/model", "https://openrouter.ai/api/v1", {
    apiKey: "k", structured: "json_schema", label: "OpenRouter",
    fetch: fakeFetch([{ status: 400, body: { error: { message: "response_format json_schema is not supported by this model" } } }, { body: answer("{\"verdict\":\"ok\"}") }], retried),
  });
  const result = await router.complete({ system: "Triage.", messages: [{ role: "user", content: [{ type: "text", text: "go" }] }], responseSchema: schema });
  assert.equal(retried.length, 2);
  assert.equal((retried[0]?.body.response_format as { type: string }).type, "json_schema");
  assert.equal((retried[1]?.body.response_format as { type: string }).type, "json_object");
  assert.equal(result.content[0]?.type, "text");
});

test("a model without tools gets a clear message; credentials errors point to Settings", async () => {
  const noTools = new OpenAiCompatibleProvider("deepseek", "deepseek-reasoner", "https://api.deepseek.com/v1", {
    apiKey: "k", label: "DeepSeek", fetch: fakeFetch([{ status: 400, body: { error: { message: "This model does not support function calling (tools)" } } }]),
  });
  await assert.rejects(
    noTools.complete({ system: "s", messages: [{ role: "user", content: [{ type: "text", text: "q" }] }], tools: [{ name: "list_projects", description: "d", inputSchema: { type: "object" } }] }),
    /does not support tools, which Ask Qualnexa needs/,
  );

  const unauthorized = new OpenAiCompatibleProvider("gemini", "gemini-2.5-flash", "https://x", { apiKey: "bad", label: "Google Gemini", fetch: fakeFetch([{ status: 401, body: { error: { message: "API key not valid" } } }]) });
  await assert.rejects(unauthorized.complete({ system: "s", messages: [] }), /Google Gemini rejected the credentials \(401\): check the API key in Settings/);
});

test("Azure OpenAI calls its deployment with the api-key header", async () => {
  const config = readAiConfig({
    QUALNEXA_AI_PROVIDER: "azure-openai", QUALNEXA_AI_MODEL: "gpt4o-prod", AZURE_OPENAI_ENDPOINT: "https://acme.openai.azure.com/", AZURE_OPENAI_API_KEY: "az-key",
  });
  assert.equal(config.ready, true);
  const provider = createAiProvider(config) as OpenAiCompatibleProvider;
  const calls: Call[] = [];
  (provider as unknown as { options: { fetch: typeof fetch } }).options.fetch = fakeFetch([{ body: answer("hi") }], calls);
  await provider.complete({ system: "s", messages: [{ role: "user", content: [{ type: "text", text: "q" }] }] });
  assert.equal(calls[0]?.url, "https://acme.openai.azure.com/openai/deployments/gpt4o-prod/chat/completions?api-version=2024-10-21");
  const headers = calls[0]?.init.headers as Record<string, string>;
  assert.equal(headers["api-key"], "az-key");
  assert.equal(headers.Authorization, undefined);
});

test("models are listed from /models, Ollama tags and GitHub's catalog; errors keep the key out", async () => {
  clearModelCache();
  const calls: Call[] = [];
  const openrouter = readAiConfig({ QUALNEXA_AI_PROVIDER: "openrouter", OPENROUTER_API_KEY: "or-key", QUALNEXA_AI_MODEL: "x" });
  const listed = await listProviderModels(openrouter, { fetchImpl: fakeFetch([{ body: { data: [{ id: "z/model", name: "Z" }, { id: "a/model" }, { id: "a/model" }] } }], calls) });
  assert.deepEqual(listed.models.map((model) => model.id), ["a/model", "z/model"]);
  assert.equal(calls[0]?.url, "https://openrouter.ai/api/v1/models");

  const gemini = readAiConfig({ QUALNEXA_AI_PROVIDER: "gemini", GEMINI_API_KEY: "g", QUALNEXA_AI_MODEL: "x" });
  const geminiModels = await listProviderModels(gemini, { fetchImpl: fakeFetch([{ body: { data: [{ id: "models/gemini-2.5-flash" }] } }]) });
  assert.deepEqual(geminiModels.models.map((model) => model.id), ["gemini-2.5-flash"], "Gemini ids without the models/ prefix");

  const ollama = readAiConfig({ QUALNEXA_AI_PROVIDER: "ollama", QUALNEXA_AI_MODEL: "q" });
  const ollamaCalls: Call[] = [];
  const local = await listProviderModels(ollama, { fetchImpl: fakeFetch([{ body: { models: [{ name: "qwen3:14b", details: { parameter_size: "14.8B" } }] } }], ollamaCalls) });
  assert.equal(ollamaCalls[0]?.url, "http://127.0.0.1:11434/api/tags");
  assert.equal(local.models[0]?.label, "qwen3:14b · 14.8B");

  const github = readAiConfig({ QUALNEXA_AI_PROVIDER: "github", GITHUB_MODELS_TOKEN: "ghp_x", QUALNEXA_AI_MODEL: "x" });
  const githubModels = await listProviderModels(github, { fetchImpl: fakeFetch([{ body: [{ id: "openai/gpt-4.1", name: "GPT-4.1", publisher: "OpenAI" }] }]) });
  assert.deepEqual(githubModels.models[0], { id: "openai/gpt-4.1", label: "GPT-4.1", owner: "OpenAI" });

  const groq = readAiConfig({ QUALNEXA_AI_PROVIDER: "groq", GROQ_API_KEY: "secret-groq", QUALNEXA_AI_MODEL: "x" });
  await assert.rejects(listProviderModels(groq, { fetchImpl: fakeFetch([{ status: 401, body: { error: { message: "Invalid API Key" } } }]) }), (error: unknown) => error instanceof ModelListingError && /Groq answered 401: Invalid API Key/.test(error.message) && !error.message.includes("secret-groq"));

  await assert.rejects(listProviderModels(readAiConfig({ QUALNEXA_AI_PROVIDER: "azure-openai" })), /deployment names/);
});
