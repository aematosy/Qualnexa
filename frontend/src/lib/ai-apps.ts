export type AppId = "CLAUDE" | "CODEX" | "COPILOT" | "ANTIGRAVITY";

/** The name that each app gives itself when it asks to connect. */
const NAMES: Record<AppId, RegExp> = {
  CLAUDE: /claude/i,
  CODEX: /codex|chatgpt/i,
  COPILOT: /visual studio code|vs ?code|copilot/i,
  ANTIGRAVITY: /antigravity/i,
};

export function connectionsOf<T extends { name: string }>(app: AppId, connections: T[]): T[] {
  return connections.filter((item) => NAMES[app].test(item.name));
}
