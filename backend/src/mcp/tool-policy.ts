import { hideCode, hideLocalPaths, hideQuotedCode } from "../adapters/source/hide-source.js";
import { ASSISTANT_TOOLS } from "../core/ai/agents/assistant-agent.js";
import type { AgentTool } from "../core/ai/agent-loop.js";
import { SOURCE_SCOPE, type Scope } from "../core/connections/scopes.js";

/** The permission that each tool needs. A tool that is not here is not offered by MCP. */
const NEEDS: Record<string, { scope: Scope; heavy?: true }> = {
  list_projects: { scope: "mcp:projects:read" },
  list_executions: { scope: "mcp:runs:read" },
  get_execution: { scope: "mcp:runs:read" },
  get_test_history: { scope: "mcp:runs:read", heavy: true },
  quality_overview: { scope: "mcp:reports:read", heavy: true },
  search_failures: { scope: "mcp:reports:read", heavy: true },
  get_ai_triage: { scope: "mcp:reports:read" },
  get_execution_logs: { scope: "mcp:artifacts:read", heavy: true },
  get_test_source: { scope: SOURCE_SCOPE, heavy: true },
};

export interface McpTool { tool: AgentTool<any>; name: string; scope: Scope; heavy: boolean }

export const MCP_TOOLS: McpTool[] = ASSISTANT_TOOLS.flatMap((tool) => {
  const { name } = tool.definition;
  const needs = NEEDS[name];
  return needs ? [{ tool, name, scope: needs.scope, heavy: needs.heavy ?? false }] : [];
});

const titleOf = (name: string) => name.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase()).replace(" ai ", " AI ");

/** As the protocol lists it. */
export function describeTool({ tool, name }: McpTool) {
  const title = titleOf(name);
  return {
    name, title, description: tool.definition.description, inputSchema: tool.definition.inputSchema as { type: "object" },
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  };
}

/** Names that people gave to their things: they are not code even if they read like a step. */
const NAMES = new Set(["id", "name", "test", "project", "projectName", "suite", "environment", "branch", "category", "status"]);

function eachText(value: unknown, change: (text: string, key: string) => string, key = ""): unknown {
  if (typeof value === "string") return change(value, key);
  if (Array.isArray(value)) return value.map((item) => eachText(item, change, key));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, eachText(item, change, name)]));
  return value;
}

/**
 * What of a result goes out. Paths of a computer, never. Without permission
 * for the code, no other tool gives it either: not the lines that a framework
 * prints in a message or a log, nor what an AI analysis quoted of it.
 */
export function shapeResult(name: string, value: unknown, scopes: readonly Scope[]): unknown {
  if (scopes.includes(SOURCE_SCOPE)) return eachText(value, hideLocalPaths);
  if (name === "get_ai_triage") return eachText(withoutQuotes(value), (text, key) => hideLocalPaths(NAMES.has(key) ? text : hideQuotedCode(text)));
  return eachText(value, (text, key) => hideLocalPaths(NAMES.has(key) ? text : hideCode(text)));
}

/** The analysis was given the code: what it cites and what it proposes to write are left out. */
function withoutQuotes(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("findings" in value) || !Array.isArray(value.findings)) return value;
  const { nextSteps: _steps, ...rest } = value as Record<string, unknown> & { findings: unknown[]; nextSteps?: unknown };
  return {
    ...rest,
    findings: value.findings.map((finding) => {
      const { evidence: _evidence, suggestedFix: _fix, ...kept } = finding as Record<string, unknown>;
      return kept;
    }),
    note: "The evidence and the fix quote the code of the tests, which this app may not read.",
  };
}
