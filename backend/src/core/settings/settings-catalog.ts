export type SettingSection = "ai" | "email" | "auth" | "access";
export type SettingType = "enum" | "string" | "url" | "secret" | "bool" | "int" | "domains" | "sender";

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
}

/**
 * The only settings editable from the UI. Each key is also the name of the
 * environment variable that overrides it. Deployment values (public URL,
 * bootstrap admins, master key, host, port) stay environment-only.
 */
export const SETTINGS: SettingDefinition[] = [
  { key: "QUALNEXA_AI_PROVIDER", section: "ai", type: "enum", label: "Provider", options: ["anthropic", "openai", "ollama"] },
  { key: "QUALNEXA_AI_MODEL", section: "ai", type: "string", label: "Model", placeholder: "claude-opus-5-5 · gpt-… · qwen3:14b", help: "Required for OpenAI and Ollama. Claude defaults to claude-opus-5-5." },
  { key: "QUALNEXA_AI_EFFORT", section: "ai", type: "enum", label: "Effort (Claude)", options: ["low", "medium", "high", "xhigh", "max"] },
  { key: "QUALNEXA_AI_BASE_URL", section: "ai", type: "url", label: "Base URL", placeholder: "http://127.0.0.1:11434/v1", help: "OpenAI-compatible endpoint (Ollama, proxies)." },
  { key: "ANTHROPIC_API_KEY", section: "ai", type: "secret", label: "Anthropic API key", help: "Without it, the credentials of `ant auth login` on the backend machine are used." },
  { key: "OPENAI_API_KEY", section: "ai", type: "secret", label: "OpenAI API key" },
  { key: "RESEND_API_KEY", section: "email", type: "secret", label: "Resend API key", help: "Without it, emails go to the local dev mailbox (never in production)." },
  { key: "EMAIL_FROM", section: "email", type: "sender", label: "Sender", placeholder: "Qualnexa <noreply@your-domain.com>" },
  { key: "GOOGLE_CLIENT_ID", section: "auth", type: "string", label: "Google client ID" },
  { key: "GOOGLE_CLIENT_SECRET", section: "auth", type: "secret", label: "Google client secret" },
  { key: "GITHUB_CLIENT_ID", section: "auth", type: "string", label: "GitHub client ID" },
  { key: "GITHUB_CLIENT_SECRET", section: "auth", type: "secret", label: "GitHub client secret" },
  { key: "QUALNEXA_ALLOWED_DOMAINS", section: "access", type: "domains", label: "Allowed email domains", placeholder: "company.com, partner.io", help: "Anyone with a verified email of these domains can join as member." },
  { key: "QUALNEXA_OPEN_SIGNUP", section: "access", type: "bool", label: "Open sign-up", help: "Anyone can create an account. Keep it off for private instances." },
  { key: "QUALNEXA_SESSION_DAYS", section: "access", type: "int", label: "Session length (days)", min: 1, max: 90 },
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

    default:
      if (value.length > 500) return fail("is too long.");
      return value;
  }
}
