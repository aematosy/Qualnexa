/**
 * The AI providers Qualnexa can use. Everything except Claude and Copilot speaks the
 * OpenAI Chat Completions protocol; differences are declared here, not
 * coded per provider (Azure OpenAI only changes the URL and the key header).
 */

export type AiProviderKind = "anthropic" | "openai-compatible" | "azure-openai" | "copilot";

/** How a provider returns structured answers. */
export type StructuredSupport = "json_schema" | "json_object" | "prompt";

/** How to list the models a provider offers. */
export type ModelListing = "openai-list" | "anthropic-list" | "github-catalog" | "ollama" | "copilot" | "none";

export interface ProviderEntry {
  id: string;
  label: string;
  kind: AiProviderKind;
  description: string;
  defaultBaseUrl?: string | undefined;
  /** Setting / environment variable holding the secret, if any. */
  keyEnv?: string | undefined;
  keyRequired: boolean;
  /** Needs QUALNEXA_AI_BASE_URL (custom servers). */
  baseUrlRequired?: boolean | undefined;
  structured: StructuredSupport;
  tools: "yes" | "model-dependent";
  /** Asked of the models that reason, when their own default makes people wait. */
  reasoning?: "low" | undefined;
  models: ModelListing;
  modelHint: string;
  defaultModel?: string | undefined;
  keyUrl?: string | undefined;
  docsUrl: string;
  badges: Array<"Local" | "Open models" | "Many models">;
  /** Data leaves the machine. */
  external: boolean;
}

export const PROVIDERS: ProviderEntry[] = [
  {
    id: "anthropic", label: "Anthropic Claude", kind: "anthropic", description: "Claude models with the official SDK.",
    keyEnv: "ANTHROPIC_API_KEY", keyRequired: false, structured: "json_schema", tools: "yes", models: "anthropic-list",
    modelHint: "claude-opus-5-5", defaultModel: "claude-opus-5-5", keyUrl: "https://console.anthropic.com/settings/keys", docsUrl: "https://docs.claude.com", badges: [], external: true,
  },
  {
    id: "openai", label: "OpenAI (ChatGPT)", kind: "openai-compatible", description: "GPT models of the OpenAI API.",
    defaultBaseUrl: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY", keyRequired: true, structured: "json_schema", tools: "yes", models: "openai-list",
    modelHint: "load the models of your account", keyUrl: "https://platform.openai.com/api-keys", docsUrl: "https://platform.openai.com/docs", badges: [], external: true,
  },
  {
    id: "gemini", label: "Google Gemini", kind: "openai-compatible", description: "Gemini through its OpenAI-compatible API (Google AI Studio key).",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY", keyRequired: true, structured: "json_schema", tools: "yes", reasoning: "low", models: "openai-list",
    modelHint: "gemini-2.5-flash, gemini-2.5-pro…", keyUrl: "https://aistudio.google.com/apikey", docsUrl: "https://ai.google.dev/gemini-api/docs/openai", badges: [], external: true,
  },
  {
    id: "copilot", label: "GitHub Copilot", kind: "copilot", description: "Your GitHub Copilot plan, with a GitHub token.",
    keyEnv: "QUALNEXA_COPILOT_TOKEN", keyRequired: true, structured: "prompt", tools: "yes", models: "copilot",
    modelHint: "auto", defaultModel: "auto", keyUrl: "https://github.com/settings/personal-access-tokens/new", docsUrl: "https://docs.github.com/copilot/how-tos/copilot-sdk", badges: [], external: true,
  },
  {
    id: "github", label: "GitHub Models", kind: "openai-compatible", description: "Models of the GitHub catalog (OpenAI, Llama, DeepSeek, Mistral, Phi…) with a GitHub token.",
    defaultBaseUrl: "https://models.github.ai/inference", keyEnv: "GITHUB_MODELS_TOKEN", keyRequired: true, structured: "json_schema", tools: "model-dependent", models: "github-catalog",
    modelHint: "openai/gpt-4.1, meta/Llama-3.3-70B-Instruct…", keyUrl: "https://github.com/settings/personal-access-tokens", docsUrl: "https://docs.github.com/github-models", badges: ["Open models", "Many models"], external: true,
  },
  {
    id: "azure-openai", label: "Azure OpenAI", kind: "azure-openai", description: "Your Azure OpenAI resource: the model is the deployment name.",
    keyEnv: "AZURE_OPENAI_API_KEY", keyRequired: true, structured: "json_schema", tools: "yes", models: "none",
    modelHint: "deployment name", keyUrl: "https://portal.azure.com", docsUrl: "https://learn.microsoft.com/azure/ai-services/openai/", badges: [], external: true,
  },
  {
    id: "openrouter", label: "OpenRouter", kind: "openai-compatible", description: "Hundreds of open and commercial models with one key.",
    defaultBaseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY", keyRequired: true, structured: "json_schema", tools: "model-dependent", models: "openai-list",
    modelHint: "meta-llama/llama-3.3-70b-instruct, google/gemini-2.5-flash…", keyUrl: "https://openrouter.ai/keys", docsUrl: "https://openrouter.ai/docs", badges: ["Open models", "Many models"], external: true,
  },
  {
    id: "groq", label: "Groq", kind: "openai-compatible", description: "Very fast open models (Llama, Qwen, GPT-OSS…).",
    defaultBaseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY", keyRequired: true, structured: "json_object", tools: "model-dependent", models: "openai-list",
    modelHint: "llama-3.3-70b-versatile…", keyUrl: "https://console.groq.com/keys", docsUrl: "https://console.groq.com/docs", badges: ["Open models"], external: true,
  },
  {
    id: "mistral", label: "Mistral AI", kind: "openai-compatible", description: "Mistral and Codestral models.",
    defaultBaseUrl: "https://api.mistral.ai/v1", keyEnv: "MISTRAL_API_KEY", keyRequired: true, structured: "json_schema", tools: "yes", models: "openai-list",
    modelHint: "mistral-large-latest, mistral-small-latest…", keyUrl: "https://console.mistral.ai/api-keys", docsUrl: "https://docs.mistral.ai", badges: ["Open models"], external: true,
  },
  {
    id: "deepseek", label: "DeepSeek", kind: "openai-compatible", description: "DeepSeek chat and reasoning models.",
    defaultBaseUrl: "https://api.deepseek.com/v1", keyEnv: "DEEPSEEK_API_KEY", keyRequired: true, structured: "json_object", tools: "model-dependent", models: "openai-list",
    modelHint: "deepseek-chat, deepseek-reasoner", keyUrl: "https://platform.deepseek.com/api_keys", docsUrl: "https://api-docs.deepseek.com", badges: ["Open models"], external: true,
  },
  {
    id: "xai", label: "xAI Grok", kind: "openai-compatible", description: "Grok models of xAI.",
    defaultBaseUrl: "https://api.x.ai/v1", keyEnv: "XAI_API_KEY", keyRequired: true, structured: "json_schema", tools: "yes", models: "openai-list",
    modelHint: "grok-4…", keyUrl: "https://console.x.ai", docsUrl: "https://docs.x.ai", badges: [], external: true,
  },
  {
    id: "ollama", label: "Ollama", kind: "openai-compatible", description: "Open models running on this machine: data stays here.",
    defaultBaseUrl: "http://127.0.0.1:11434/v1", keyRequired: false, structured: "json_schema", tools: "model-dependent", models: "ollama",
    modelHint: "qwen3:14b, llama3.1…", docsUrl: "https://ollama.com/library", badges: ["Local", "Open models"], external: false,
  },
  {
    id: "lmstudio", label: "LM Studio", kind: "openai-compatible", description: "Open models served by LM Studio on this machine.",
    defaultBaseUrl: "http://127.0.0.1:1234/v1", keyRequired: false, structured: "json_schema", tools: "model-dependent", models: "openai-list",
    modelHint: "model loaded in LM Studio", docsUrl: "https://lmstudio.ai/docs", badges: ["Local", "Open models"], external: false,
  },
  {
    id: "openai-compatible", label: "OpenAI-compatible (custom)", kind: "openai-compatible", description: "Any server with the OpenAI API: vLLM, LocalAI, LiteLLM, an internal gateway…",
    keyEnv: "QUALNEXA_AI_API_KEY", keyRequired: false, baseUrlRequired: true, structured: "json_object", tools: "model-dependent", models: "openai-list",
    modelHint: "model name of your server", docsUrl: "https://platform.openai.com/docs/api-reference/chat", badges: ["Open models"], external: true,
  },
];

export const PROVIDER_IDS = PROVIDERS.map((provider) => provider.id);

const BY_ID = new Map(PROVIDERS.map((provider) => [provider.id, provider]));

export function providerEntry(id: string | undefined): ProviderEntry | undefined {
  return id ? BY_ID.get(id.trim().toLowerCase()) : undefined;
}

export const DEFAULT_AZURE_API_VERSION = "2024-10-21";
