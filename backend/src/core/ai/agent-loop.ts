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

export interface AgentTool<Input> {
  definition: AiToolDefinition;
  input: z.ZodType<Input>;
  run: (input: Input) => Promise<unknown>;
}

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
 * Manual tool loop shared by every provider: ask, run the requested
 * read-only tools (inputs validated), return their results, until the model
 * answers or the iteration limit is reached. Tool errors go back to the
 * model as error results instead of stopping the run.
 */
export async function runAgent(
  provider: AiProvider,
  options: {
    system: string;
    messages: AiMessage[];
    tools: AgentTool<any>[];
    maxIterations?: number;
    onStep?: (step: AgentStep) => unknown;
  },
): Promise<AgentRunResult> {

  const messages = [...options.messages];
  const steps: AgentStep[] = [];
  const usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
  const byName = new Map(options.tools.map((tool) => [tool.definition.name, tool]));
  const limit = options.maxIterations ?? MAX_AGENT_ITERATIONS;
  let model = provider.model;

  for (let iteration = 0; iteration < limit; iteration += 1) {
    const completion = await provider.complete({
      system: options.system,
      messages,
      tools: options.tools.map((tool) => tool.definition),
    });

    usage.inputTokens += completion.usage.inputTokens;
    usage.outputTokens += completion.usage.outputTokens;
    model = completion.model;

    messages.push({ role: "assistant", content: completion.content, native: completion.native, nativeProvider: provider.id });

    if (completion.stopReason === "refusal") {
      throw new AiResponseError("The model declined to answer this request.");
    }

    const calls = completion.content.filter((block) => block.type === "tool_call");

    if (completion.stopReason !== "tool_use" || calls.length === 0) {
      if (completion.stopReason === "max_tokens" && !textOf(completion.content)) {
        throw new AiResponseError("The model ran out of output tokens before answering.");
      }
      return { answer: textOf(completion.content), messages, steps, usage, model };
    }

    // All results of one turn go back in a single user message.
    // Steps are reported as they finish (live trace) but kept in call order.
    const turnSteps: AgentStep[] = [];
    const results = await Promise.all(calls.map(async (call, index) => {
      const started = Date.now();
      const tool = byName.get(call.name);

      if (!tool) {
        const step = { tool: call.name, input: call.input, ok: false, summary: "Unknown tool", durationMs: 0 };
        await options.onStep?.(step);
        turnSteps[index] = step;
        return { type: "tool_result" as const, toolCallId: call.id, content: `Unknown tool: ${call.name}`, isError: true };
      }

      const parsed = tool.input.safeParse(call.input ?? {});

      if (!parsed.success) {
        const message = `Invalid input: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"} ${issue.message}`).join("; ")}`;
        const step = { tool: call.name, input: call.input, ok: false, summary: message, durationMs: 0 };
        await options.onStep?.(step);
        turnSteps[index] = step;
        return { type: "tool_result" as const, toolCallId: call.id, content: message, isError: true };
      }

      try {
        const content = serialize(await tool.run(parsed.data));
        const step = { tool: call.name, input: parsed.data, ok: true, summary: content.slice(0, 160), durationMs: Date.now() - started };
        await options.onStep?.(step);
        turnSteps[index] = step;
        return { type: "tool_result" as const, toolCallId: call.id, content };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Tool failed.";
        const step = { tool: call.name, input: parsed.data, ok: false, summary: message, durationMs: Date.now() - started };
        await options.onStep?.(step);
        turnSteps[index] = step;
        return { type: "tool_result" as const, toolCallId: call.id, content: message, isError: true };
      }
    }));

    steps.push(...turnSteps);
    messages.push({ role: "user", content: results });
  }

  throw new AiResponseError(`The assistant did not finish within ${limit} steps.`);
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
    // Some local models wrap JSON in fences or add reasoning tags.
    const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    try {
      const value = options.schema.parse(JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned));
      return { value, usage, model: completion.model };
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
