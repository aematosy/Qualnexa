/**
 * Provider-neutral conversation model. Each assistant turn may keep the
 * provider's own content (`native`) so it can be sent back unchanged in a
 * tool loop (Claude requires its thinking blocks to be replayed as-is).
 */
export type AiContent =
  | { type: "text"; text: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | { type: "tool_result"; toolCallId: string; content: string; isError?: boolean | undefined };

export interface AiMessage {
  role: "user" | "assistant";
  content: AiContent[];
  /** The provider's raw content for this assistant turn, replayed verbatim. */
  native?: unknown;
  /** Provider that produced `native`; another provider ignores it. */
  nativeProvider?: AiProviderId | undefined;
}

export interface AiToolDefinition {
  name: string;
  description: string;
  /** JSON Schema of the tool input (an object schema). */
  inputSchema: Record<string, unknown>;
}

/** An id of the provider catalog (core/ai/provider-catalog.ts). */
export type AiProviderId = string;

export interface AiCompletionRequest {
  system: string;
  messages: AiMessage[];
  tools?: AiToolDefinition[] | undefined;
  /** JSON Schema the final answer must follow (structured output). */
  responseSchema?: Record<string, unknown> | undefined;
  maxTokens?: number | undefined;
  /** Someone is waiting in a chat: reason as little as the model allows. */
  quick?: boolean | undefined;
  /** Asks for the answer as it is written; gets each new piece of text. */
  onText?: ((piece: string) => void) | undefined;
  /** Someone stopped waiting for the answer. */
  signal?: AbortSignal | undefined;
}

/** Runs one tool for the model: its result, or why it could not run. */
export type AiToolCaller = (name: string, input: unknown) => Promise<{ content: string; isError: boolean }>;

export type AiStopReason = "end" | "tool_use" | "max_tokens" | "refusal";

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiCompletion {
  content: AiContent[];
  native?: unknown;
  stopReason: AiStopReason;
  usage: AiUsage;
  /** Model that actually answered (may differ after a server-side fallback). */
  model: string;
}

export interface AiProvider {
  readonly id: AiProviderId;
  readonly model: string;
  complete(request: AiCompletionRequest): Promise<AiCompletion>;
  /** Only for the ones that ask for the tools by themselves until they answer (GitHub Copilot). */
  converse?(request: AiCompletionRequest, callTool: AiToolCaller): Promise<AiCompletion>;
}

export class AiNotConfiguredError extends Error {}

export class AiResponseError extends Error {}

export function textOf(content: AiContent[]): string {
  return content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n")
    .trim();
}
