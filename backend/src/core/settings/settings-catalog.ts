import {
  PROVIDER_IDS,
} from "../ai/provider-catalog.js";

export type SettingSection = "ai" | "email" | "auth" | "access" | "storage" | "github" | "limits";
/** What each space decides for itself; the rest is of the whole installation, and only its owner changes it. */
const SPACE_SECTIONS: ReadonlySet<SettingSection> = new Set(["ai", "github"]);

export function isOfSpace(definition: Pick<SettingDefinition, "section">): boolean {
  return SPACE_SECTIONS.has(definition.section);
}

export type SettingType = "enum" | "string" | "url" | "secret" | "bool" | "int" | "domains" | "sender" | "text";

export interface SettingDefinition {
  key: string;
  section: SettingSection;
  type: SettingType;
  label: string;
  help?: string;
  options?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  /** What applies while nobody chooses. */
  defaultValue?: string;
  /** AI provider (catalog id) this setting belongs to; shown only for it. */
  provider?: string;
}

/**
 * The only settings editable from the UI. Each key is also the name of the
 * environment variable that overrides it. Deployment values (public URL,
 * bootstrap admins, master key, host, port) stay environment-only.
 */
export const SETTINGS: SettingDefinition[] = [
  { key: "QUALNEXA_AI_PROVIDER", section: "ai", type: "enum", label: "Provider", options: PROVIDER_IDS },
  { key: "QUALNEXA_AI_MODEL", section: "ai", type: "string", label: "Model", placeholder: "Load the models of the provider or type one", help: "Claude defaults to claude-opus-5-5. For Azure OpenAI, the deployment name." },
  { key: "QUALNEXA_AI_MODELS", section: "ai", type: "string", label: "Models of the other AIs of the chat", help: "provider=model, separated by commas." },
  { key: "QUALNEXA_AI_EFFORT", section: "ai", type: "enum", label: "Effort (Claude)", options: ["low", "medium", "high", "xhigh", "max"], provider: "anthropic" },
  { key: "QUALNEXA_AI_AUTO_ANALYSIS", section: "ai", type: "bool", label: "Analyze failed runs by itself", defaultValue: "true", help: "The result appears in the run. Each analysis uses your AI key." },
  { key: "QUALNEXA_AI_DAILY_ANALYSES", section: "ai", type: "int", label: "At most in 24 hours", defaultValue: "20", min: 1, max: 1000, help: "The ones that you ask for do not count." },
  { key: "QUALNEXA_AI_TEAM_RULES", section: "ai", type: "text", label: "Rules of your team", placeholder: "If the login fails in ci, check first that the .env file exists.", help: "The analyst and the chat follow them. Do not write passwords here." },
  { key: "QUALNEXA_AI_BASE_URL", section: "ai", type: "url", label: "Base URL", placeholder: "Default of the provider", help: "Replaces the default URL of the provider (proxies, other ports). Required for custom servers." },
  { key: "ANTHROPIC_API_KEY", section: "ai", type: "secret", label: "Anthropic API key", help: "From the Anthropic Console.", provider: "anthropic" },
  { key: "OPENAI_API_KEY", section: "ai", type: "secret", label: "OpenAI API key", provider: "openai" },
  { key: "GEMINI_API_KEY", section: "ai", type: "secret", label: "Gemini API key", help: "From Google AI Studio.", provider: "gemini" },
  { key: "QUALNEXA_COPILOT_TOKEN", section: "ai", type: "secret", label: "GitHub token", help: "Fine-grained personal access token with the “Copilot Requests” permission.", provider: "copilot" },
  { key: "GITHUB_MODELS_TOKEN", section: "ai", type: "secret", label: "GitHub token", help: "Fine-grained personal access token with the “Models: read” permission.", provider: "github" },
  { key: "AZURE_OPENAI_ENDPOINT", section: "ai", type: "url", label: "Azure endpoint", placeholder: "https://<resource>.openai.azure.com", provider: "azure-openai" },
  { key: "AZURE_OPENAI_API_KEY", section: "ai", type: "secret", label: "Azure OpenAI key", provider: "azure-openai" },
  { key: "AZURE_OPENAI_API_VERSION", section: "ai", type: "string", label: "API version", placeholder: "2024-10-21", provider: "azure-openai" },
  { key: "OPENROUTER_API_KEY", section: "ai", type: "secret", label: "OpenRouter API key", provider: "openrouter" },
  { key: "GROQ_API_KEY", section: "ai", type: "secret", label: "Groq API key", provider: "groq" },
  { key: "MISTRAL_API_KEY", section: "ai", type: "secret", label: "Mistral API key", provider: "mistral" },
  { key: "DEEPSEEK_API_KEY", section: "ai", type: "secret", label: "DeepSeek API key", provider: "deepseek" },
  { key: "XAI_API_KEY", section: "ai", type: "secret", label: "xAI API key", provider: "xai" },
  { key: "QUALNEXA_AI_API_KEY", section: "ai", type: "secret", label: "API key (optional)", help: "Sent as a Bearer token to your server.", provider: "openai-compatible" },
  { key: "RESEND_API_KEY", section: "email", type: "secret", label: "Resend API key", help: "Without it, emails go to the local dev mailbox (never in production)." },
  { key: "EMAIL_FROM", section: "email", type: "sender", label: "Sender", placeholder: "Qualnexa <noreply@your-domain.com>" },
  { key: "GOOGLE_CLIENT_ID", section: "auth", type: "string", label: "Google client ID", placeholder: "Paste the client ID" },
  { key: "GOOGLE_CLIENT_SECRET", section: "auth", type: "secret", label: "Google client secret" },
  { key: "GITHUB_CLIENT_ID", section: "auth", type: "string", label: "GitHub client ID", placeholder: "Paste the client ID" },
  { key: "GITHUB_CLIENT_SECRET", section: "auth", type: "secret", label: "GitHub client secret" },
  { key: "QUALNEXA_ALLOWED_DOMAINS", section: "access", type: "domains", label: "Allowed email domains", placeholder: "company.com, partner.io", help: "Anyone with a verified email of these domains can create an account, with a space of its own." },
  { key: "QUALNEXA_OPEN_SIGNUP", section: "access", type: "bool", label: "Open sign-up", help: "Anyone can create an account, with a space of its own. They never see yours." },
  { key: "QUALNEXA_SESSION_DAYS", section: "access", type: "int", label: "Session length (days)", min: 1, max: 90 },
  { key: "QUALNEXA_GITHUB_TOKEN", section: "github", type: "secret", label: "GitHub key", help: "Fine-grained personal access token with Actions (read and write) and Contents (read)." },
  { key: "QUALNEXA_FILES_RETENTION_DAYS", section: "storage", type: "int", label: "Keep reports and evidence (days)", placeholder: "Forever", min: 1, max: 3650, help: "Older files are deleted for good; the run and its results stay." },
  { key: "QUALNEXA_LIMIT_PROJECTS", section: "limits", type: "int", label: "Projects", defaultValue: "5", min: 1, max: 1000 },
  { key: "QUALNEXA_LIMIT_COMPUTERS", section: "limits", type: "int", label: "Computers", defaultValue: "2", min: 1, max: 100 },
  { key: "QUALNEXA_LIMIT_RUNS_MONTH", section: "limits", type: "int", label: "Runs a month", defaultValue: "200", min: 1, max: 100000, help: "Also the ones that arrive from CI." },
  { key: "QUALNEXA_LIMIT_RUNS_AT_ONCE", section: "limits", type: "int", label: "Runs at the same time", defaultValue: "1", min: 1, max: 20 },
  { key: "QUALNEXA_LIMIT_STORAGE_MB", section: "limits", type: "int", label: "Reports and evidence (MB)", defaultValue: "500", min: 1, max: 1000000, help: "When it is full, new runs keep their results without files." },
  { key: "QUALNEXA_LIMIT_KEEP_DAYS", section: "limits", type: "int", label: "Keep files and logs (days)", defaultValue: "14", min: 1, max: 3650, help: "Older ones are deleted for good; the run and its results stay." },
  { key: "QUALNEXA_LIMIT_LOG_MB", section: "limits", type: "int", label: "Log of each run (MB)", defaultValue: "10", min: 1, max: 100 },
  { key: "QUALNEXA_LOGS_RETENTION_DAYS", section: "storage", type: "int", label: "Keep logs (days)", placeholder: "Forever", min: 1, max: 3650, help: "Older logs are deleted for good; the run and its results stay." },
];

export const SETTING_BY_KEY = new Map(SETTINGS.map((definition) => [definition.key, definition]));

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export class SettingValidationError extends Error {}

/** Normalised string to store for `raw`, or throws SettingValidationError. */
export function normaliseSetting(definition: SettingDefinition, raw: unknown): string {
  const fail = (message: string): never => {
    throw new SettingValidationError(`${definition.label}: ${message}`);
  };

  switch (definition.type) {
    case "bool":
      if (typeof raw === "boolean") return String(raw);
      if (raw === "true" || raw === "false") return raw;
      return fail("must be true or false.");

    case "int": {
      const value = typeof raw === "number" ? raw : typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
      if (!Number.isInteger(value) || value < (definition.min ?? 0) || value > (definition.max ?? Number.MAX_SAFE_INTEGER)) {
        return fail(`must be a whole number between ${definition.min} and ${definition.max}.`);
      }
      return String(value);
    }

    default:
      break;
  }

  if (typeof raw !== "string") return fail("must be text.");
  const value = raw.trim();
  if (!value) return fail("cannot be empty (use clear to remove it).");

  switch (definition.type) {
    case "enum":
      if (!definition.options?.includes(value.toLowerCase())) return fail(`must be one of ${definition.options?.join(", ")}.`);
      return value.toLowerCase();

    case "url":
      try {
        const url = new URL(value);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
      } catch {
        return fail("must be an http(s) URL.");
      }
      return value.replace(/\/+$/, "");

    case "domains": {
      const domains = [...new Set(value.toLowerCase().split(/[\s,;]+/).map((domain) => domain.replace(/^@/, "")).filter(Boolean))];
      const invalid = domains.filter((domain) => !DOMAIN.test(domain));
      if (domains.length === 0 || invalid.length > 0) return fail(`invalid domain ${invalid.join(", ")}.`);
      return domains.join(",");
    }

    case "sender":
      if (value.length > 200 || !/^([^<>]+<\s*)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+\s*>?$/.test(value)) return fail("must be an email, e.g. Qualnexa <noreply@your-domain.com>.");
      return value;

    case "secret":
      if (value.length > 4096 || /\s/.test(value)) return fail("must be a single value without spaces.");
      return value;

    case "text":
      if (value.length > 4_000) return fail("is too long (4000 characters at most).");
      return value;

    default:
      if (value.length > 500) return fail("is too long.");
      return value;
  }
}
