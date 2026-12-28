import {
  z,
} from "zod";

import {
  AiResponseError,
  textOf,
  type AiMessage,
  type AiProvider,
  type AiToolDefinition,
  type AiUsage,
} from "./model.js";

import type { WorkspaceId } from "../workspaces/workspace.js";

export interface AgentTool<Input> {
  definition: AiToolDefinition;
  input: z.ZodType<Input>;
  /** Only reads what is of that space, whatever the model asks for. */
  run: (input: Input, workspace: WorkspaceId) => Promise<unknown>;
}

/** Something that whoever asks may be told. Any other failure is of the server, and only said there. */
export class ToolError extends Error {}

/** What they ask about does not exist in their space. It is the same answer when it is of another one. */
export class NotInSpaceError extends ToolError {}

export interface AgentStep {
  tool: string;
  input: unknown;
  ok: boolean;
  /** Short preview of the result or error, for the UI trace. */
  summary: string;
  durationMs: number;
}

export interface AgentRunResult {
  answer: string;
  messages: AiMessage[];
  steps: AgentStep[];
  usage: AiUsage;
  model: string;
}

export const MAX_AGENT_ITERATIONS = 8;
const MAX_TOOL_RESULT_CHARS = 12_000;

function serialize(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 1);
  return text.length > MAX_TOOL_RESULT_CHARS ? `${text.slice(0, MAX_TOOL_RESULT_CHARS)}\n… [truncated]` : text;
}

/**
 * Runs read-only tools by name with validated input. Errors are results for
 * the model, never exceptions.
 */
export function toolRunner(
  tools: AgentTool<any>[],
  workspace: WorkspaceId,
  /** What of the result may be given. */
  shape: (tool: string, value: unknown) => unknown = (_tool, value) => value,
): (name: string, input: unknown) => Promise<{ content: string; isError: boolean; step: AgentStep; cause?: unknown }> {
  const byName = new Map(tools.map((tool) => [tool.definition.name, tool]));

  return async (name, raw) => {
    const started = Date.now();
    const failed = (message: string, input: unknown = raw, cause?: unknown) => ({
      cause, content: message, isError: true, step: { tool: name, input, ok: false, summary: message, durationMs: Date.now() - started },
    });
    const tool = byName.get(name);
    if (!tool) return failed(`Unknown tool: ${name}`);

    const parsed = tool.input.safeParse(raw ?? {});
    if (!parsed.success) {
      return failed(`Invalid input: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"} ${issue.message}`).join("; ")}`);
    }

    try {
      const content = serialize(shape(name, await tool.run(parsed.data, workspace)));
      return { content, isError: false, step: { tool: name, input: parsed.data, ok: true, summary: content.slice(0, 160), durationMs: Date.now() - started } };
    } catch (error) {
      return failed(error instanceof ToolError ? error.message : "The tool failed.", parsed.data, error);
    }
  };
}

/**
 * Manual tool loop shared by every provider: ask, run the requested
 * read-only tools, return their results, until the model answers or the
 * iteration limit is reached.
 */
export async function runAgent(
  provider: AiProvider,
  options: {
    system: string;
    messages: AiMessage[];
    tools: AgentTool<any>[];
    workspace: WorkspaceId;
    maxIterations?: number;
    onStep?: (step: AgentStep) => unknown;
    /** The answer as it is written. Starts again when the model goes on to use more tools. */
    onDraft?: ((text: string) => void) | undefined;
    signal?: AbortSignal | undefined;
    quick?: boolean | undefined;
    /** Counts here what is spent, also when it does not finish. */
    usage?: AiUsage | undefined;
  },
): Promise<AgentRunResult> {

  const messages = [...options.messages];
  const steps: AgentStep[] = [];
  const usage: AiUsage = options.usage ?? { inputTokens: 0, outputTokens: 0 };
  const runTool = toolRunner(options.tools, options.workspace);
  const limit = options.maxIterations ?? MAX_AGENT_ITERATIONS;
  const { onDraft, signal } = options;
  let draft = "";
  const request = () => ({
    system: options.system,
    messages,
    tools: options.tools.map((tool) => tool.definition),
    ...(onDraft ? { onText: (piece: string) => { draft += piece; onDraft(draft); } } : {}),
    ...(signal ? { signal } : {}),
    ...(options.quick ? { quick: true } : {}),
  });

  if (provider.converse) {
    const completion = await provider.converse(request(), async (name, input) => {
      if (steps.length >= limit * 4) return { content: "No more tools can be used: answer with what you have.", isError: true };
      draft = "";
      const { step, ...result } = await runTool(name, input);
      steps.push(step);
      await options.onStep?.(step);
      return result;
    });
    messages.push({ role: "assistant", content: completion.content });
    return { answer: textOf(completion.content), messages, steps, usage: completion.usage, model: completion.model };
  }

  for (let iteration = 0; iteration < limit; iteration += 1) {
    draft = "";
    const completion = await provider.complete(request());

    usage.inputTokens += completion.usage.inputTokens;
    usage.outputTokens += completion.usage.outputTokens;

    messages.push({ role: "assistant", content: completion.content, native: completion.native, nativeProvider: provider.id });

    if (completion.stopReason === "refusal") {
      throw new AiResponseError("The model declined to answer this request.");
    }

    const calls = completion.content.filter((block) => block.type === "tool_call");

    if (completion.stopReason !== "tool_use" || calls.length === 0) {
      if (completion.stopReason === "max_tokens" && !textOf(completion.content)) {
        throw new AiResponseError("The model ran out of output tokens before answering.");
      }
      return { answer: textOf(completion.content), messages, steps, usage, model: completion.model };
    }

    // All results of one turn go back in a single user message.
    // Steps are reported as they finish (live trace) but kept in call order.
    const results = await Promise.all(calls.map(async (call) => {
      const { step, ...result } = await runTool(call.name, call.input);
      await options.onStep?.(step);
      return { step, result: { type: "tool_result" as const, toolCallId: call.id, ...result } };
    }));

    steps.push(...results.map(({ step }) => step));
    messages.push({ role: "user", content: results.map(({ result }) => result) });
    signal?.throwIfAborted();
  }

  throw new AiResponseError(`The assistant did not finish within ${limit} steps.`);
}

/** Reads the JSON of an answer. Some models wrap it in fences or add their reasoning. */
export function parseStructured<T>(text: string, schema: z.ZodType<T>): T {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  return schema.parse(JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned));
}

/**
 * One structured answer: asks for JSON following `jsonSchema`, validates it
 * with `schema` and retries once with the validation error.
 */
export async function completeStructured<T>(
  provider: AiProvider,
  options: { system: string; prompt: string; schema: z.ZodType<T>; jsonSchema: Record<string, unknown>; maxTokens?: number },
): Promise<{ value: T; usage: AiUsage; model: string }> {

  const messages: AiMessage[] = [{ role: "user", content: [{ type: "text", text: options.prompt }] }];
  const usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const completion = await provider.complete({
      system: options.system,
      messages,
      responseSchema: options.jsonSchema,
      maxTokens: options.maxTokens,
    });

    usage.inputTokens += completion.usage.inputTokens;
    usage.outputTokens += completion.usage.outputTokens;

    if (completion.stopReason === "refusal") {
      throw new AiResponseError("The model declined to analyze this content.");
    }

    const text = textOf(completion.content);

    try {
      return { value: parseStructured(text, options.schema), usage, model: completion.model };
    } catch (error) {
      lastError = error instanceof z.ZodError
        ? error.issues.slice(0, 5).map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")
        : "The answer was not valid JSON.";
      messages.push({ role: "assistant", content: [{ type: "text", text: text || "(empty)" }], native: completion.native, nativeProvider: provider.id });
      messages.push({ role: "user", content: [{ type: "text", text: `That answer does not match the required JSON schema (${lastError}). Reply again with only the corrected JSON object.` }] });
    }
  }

  throw new AiResponseError(`The model did not return a valid analysis: ${lastError}`);
}
