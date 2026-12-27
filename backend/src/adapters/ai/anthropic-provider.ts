import Anthropic from "@anthropic-ai/sdk";

import type {
  AiEffort,
} from "../../core/ai/config.js";

import type {
  AiCompletion,
  AiCompletionRequest,
  AiContent,
  AiMessage,
  AiProvider,
  AiStopReason,
} from "../../core/ai/model.js";

/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-6", "claude-sonnet-5-6", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

type BetaMessages = Pick<Anthropic["beta"]["messages"], "create" | "stream">;

function toAnthropicMessage(message: AiMessage): Anthropic.Beta.BetaMessageParam {
  // Claude's own blocks (thinking included) go back unchanged within a tool loop.
  if (message.role === "assistant" && message.nativeProvider === "anthropic" && Array.isArray(message.native)) {
    return { role: "assistant", content: message.native as Anthropic.Beta.BetaContentBlockParam[] };
  }

  const content: Anthropic.Beta.BetaContentBlockParam[] = message.content.map((block) => {
    switch (block.type) {
      case "text":
        return { type: "text", text: block.text };
      case "tool_call":
        return { type: "tool_use", id: block.id, name: block.name, input: block.input };
      case "tool_result":
        return { type: "tool_result", tool_use_id: block.toolCallId, content: block.content, is_error: block.isError ?? false };
    }
  });

  return { role: message.role, content };
}

function stopReasonOf(reason: Anthropic.Beta.BetaStopReason | null): AiStopReason {
  switch (reason) {
    case "tool_use": return "tool_use";
    case "max_tokens":
    case "model_context_window_exceeded": return "max_tokens";
    case "refusal": return "refusal";
    default: return "end";
  }
}

/** Claude through the official SDK (credentials: ANTHROPIC_API_KEY or `ant auth login`). */
export class AnthropicProvider implements AiProvider {
  readonly id = "anthropic" as const;
  private readonly messages: BetaMessages;

  constructor(
    readonly model: string,
    private readonly effort: AiEffort,
    options: { apiKey?: string | undefined; messages?: BetaMessages } = {},
  ) {
    this.messages = options.messages ?? new Anthropic(options.apiKey ? { apiKey: options.apiKey } : {}).beta.messages;
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    const fallbacks = FALLBACK_MODELS.has(this.model);

    const parameters = {
      model: this.model,
      // The steps of one answer repeat everything said before: pay it once.
      cache_control: { type: "ephemeral" as const },
      max_tokens: request.maxTokens ?? 16_000,
      system: request.system,
      messages: request.messages.map(toAnthropicMessage),
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
            })),
          }
        : {}),
      output_config: {
        effort: this.effort,
        ...(request.responseSchema ? { format: { type: "json_schema" as const, schema: request.responseSchema } } : {}),
      },
      // If the model declines, the API retries the same request on a fallback model.
      ...(fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    };
    const options = request.signal ? { signal: request.signal } : {};
    const { onText } = request;
    const response = onText
      ? await this.messages.stream(parameters, options).on("text", (piece) => onText(piece)).finalMessage()
      : await this.messages.create(parameters, options);

    const content: AiContent[] = response.content.flatMap((block): AiContent[] => {
      if (block.type === "text") return [{ type: "text", text: block.text }];
      if (block.type === "tool_use") return [{ type: "tool_call", id: block.id, name: block.name, input: block.input }];
      return [];
    });

    return {
      content,
      native: response.content,
      stopReason: stopReasonOf(response.stop_reason),
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
      model: response.model,
    };
  }
}

/** Turns SDK errors into short, actionable messages. */
export function describeAnthropicError(error: unknown): string | undefined {
  if (error instanceof Anthropic.AuthenticationError) return "Anthropic rejected the credentials: check the API key in Settings → AI.";
  if (error instanceof Anthropic.PermissionDeniedError) return "This Anthropic account cannot use the configured model.";
  if (error instanceof Anthropic.NotFoundError) return "The configured Claude model was not found (check QUALNEXA_AI_MODEL).";
  if (error instanceof Anthropic.RateLimitError) return "Anthropic rate limit reached; try again in a moment.";
  if (error instanceof Anthropic.BadRequestError) return `Anthropic rejected the request: ${error.message}`;
  if (error instanceof Anthropic.APIConnectionError) return "Could not reach the Anthropic API.";
  if (error instanceof Anthropic.APIError) return `Anthropic API error ${error.status ?? ""}: ${error.message}`.trim();
  if (error instanceof Error && /credentials|api key|apiKey/i.test(error.message)) return "No Anthropic credentials: add the API key in Settings → AI.";
  return undefined;
}
