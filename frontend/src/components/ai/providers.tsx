import { GitHubMark } from "../auth/brand-icons";

export interface AiChoice { provider: string; label: string; model: string; main: boolean; external: boolean }

/** The AIs with a guided connection. The others are configured in Settings. */
export const GUIDED: { id: string; name: string; plan: string; steps: string[] }[] = [
  { id: "anthropic", name: "Claude", plan: "Paid by use in Claude Console, apart from Claude Pro or Max.", steps: ["Open Claude Console and sign in", "Create a key and copy it"] },
  { id: "openai", name: "OpenAI", plan: "Paid by use in the OpenAI platform, apart from ChatGPT Plus.", steps: ["Open the OpenAI platform and sign in", "Create a secret key and copy it"] },
  { id: "gemini", name: "Gemini", plan: "Google AI Studio has a free level with limits.", steps: ["Open Google AI Studio and sign in", "Create an API key and copy it"] },
  { id: "copilot", name: "GitHub Copilot", plan: "Uses the requests of your GitHub Copilot plan.", steps: ["Open the new token page of GitHub", "In Account permissions add “Copilot Requests”, then generate it and copy it"] },
];

const MARKS: Record<string, { text: string; color: string }> = {
  anthropic: { text: "C", color: "#c4643f" },
  openai: { text: "O", color: "#0f8f6f" },
  gemini: { text: "G", color: "#3f6fe0" },
};

export function ProviderMark({ provider, size = 28 }: { provider: string; size?: number }) {
  if (provider === "copilot" || provider === "github") {
    return <span className="qc-mark" style={{ width: size, height: size, background: "#24292f" }}><GitHubMark size={size * 0.58} /></span>;
  }
  const mark = MARKS[provider] ?? { text: provider.slice(0, 1).toUpperCase(), color: "var(--accent-fill)" };
  return <span className="qc-mark" style={{ width: size, height: size, fontSize: size * 0.46, background: mark.color }} aria-hidden>{mark.text}</span>;
}
