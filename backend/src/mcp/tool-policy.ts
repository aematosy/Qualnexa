import type { z } from "zod";

import type { AgentTool } from "../core/ai/agent-loop.js";
import { ASSISTANT_TOOLS } from "../core/ai/agents/assistant-agent.js";
import { requireExecution } from "../core/ai/agents/quality-data.js";
import { SOURCE_SCOPE, type Scope } from "../core/connections/scopes.js";
import type { WorkspaceId } from "../core/workspaces/workspace.js";
import { projections } from "./projection/results.js";

type ToolName = keyof ReturnType<typeof projections>;

/** The permission that each tool needs. A tool that is not here, or has no projection, is not offered by MCP. */
const NEEDS: Record<ToolName, { scope: Scope; heavy?: true; says?: string }> = {
  list_projects: { scope: "mcp:projects:read" },
  list_executions: { scope: "mcp:runs:read" },
  get_execution: { scope: "mcp:runs:read", says: "Details of one execution: status, environment, test counts and every failure (test, catalogTestId, category and what kind of error it was)." },
  get_test_history: { scope: "mcp:runs:read", heavy: true },
  compare_runs: { scope: "mcp:runs:read", heavy: true },
  quality_overview: { scope: "mcp:reports:read", heavy: true },
  search_failures: { scope: "mcp:reports:read", heavy: true, says: "Failures of a period grouped by cause, optionally filtered by the name of a test or project, or the kind of error." },
  find_flaky_tests: { scope: "mcp:reports:read", heavy: true },
  find_slow_tests: { scope: "mcp:reports:read", heavy: true },
  get_ai_triage: { scope: "mcp:reports:read", says: "The latest saved AI analysis of an execution, if there is one: verdict, confidence and who should look at each failure." },
  get_execution_logs: { scope: "mcp:artifacts:read", heavy: true, says: "What the last lines of an execution's log say: test counts, errors, timeouts, statuses and exit codes. The lines themselves need the permission to read the code." },
  get_test_source: { scope: SOURCE_SCOPE, heavy: true },
};

export interface McpTool { tool: AgentTool<any>; name: ToolName; scope: Scope; heavy: boolean }

export const MCP_TOOLS: McpTool[] = ASSISTANT_TOOLS.flatMap((tool) => {
  const name = tool.definition.name as ToolName;
  const needs = NEEDS[name];
  return needs ? [{ tool, name, scope: needs.scope, heavy: needs.heavy ?? false }] : [];
});

const titleOf = (name: string) => name.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase()).replace(" ai ", " AI ");

/** As the protocol lists it. */
export function describeTool({ tool, name }: McpTool) {
  const title = titleOf(name);
  return {
    name, title, description: NEEDS[name].says ?? tool.definition.description, inputSchema: tool.definition.inputSchema as { type: "object" },
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  };
}

/** The data of Qualnexa → what may go out → the result of the tool. There is no other way to answer. */
export function safeTool({ tool, name }: McpTool, scopes: readonly Scope[]): AgentTool<any> {
  const code = scopes.includes(SOURCE_SCOPE);
  const project = projections(code)[name] as (raw: any) => unknown;
  return { ...tool, input: tool.input as z.ZodType<any>, run: async (input: any, workspace: WorkspaceId) => project(await read(name, tool, input, workspace, code)) };
}

async function read(name: ToolName, tool: AgentTool<any>, input: any, workspace: WorkspaceId, code: boolean): Promise<unknown> {
  if (name === "get_ai_triage") {
    const job = await requireExecution(workspace, input.executionId);
    return { analysis: await tool.run(input, workspace), tests: job.result?.tests ?? [] };
  }
  // Searching inside the messages would tell, by asking again and again, what they say.
  if (name === "search_failures" && !code && input.query) {
    const { query, ...rest } = input as { query: string };
    const needle = query.toLowerCase();
    const groups = await tool.run(rest, workspace) as { tests: { name: string }[]; projects: string[]; category: string }[];
    return groups.filter((group) => [group.category, ...group.projects, ...group.tests.map((test) => test.name)].some((text) => text.toLowerCase().includes(needle)));
  }
  return tool.run(input, workspace);
}
