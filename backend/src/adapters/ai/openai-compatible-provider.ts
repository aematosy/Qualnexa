import {
  AiResponseError,
  type AiCompletion,
  type AiCompletionRequest,
  type AiContent,
  type AiMessage,
  type AiProvider,
  type AiStopReason,
} from "../../core/ai/model.js";

type Fetch = typeof fetch;

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
}

interface ChatResponse {
  model?: string;
  choices?: {
    finish_reason?: string;
    message?: {
      content?: string | null;
      tool_calls?: { id?: string; function?: { name?: string; arguments?: string | Record<string, unknown> } }[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

/** Reasoning models served by Ollama may return their thoughts inline. */
function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

function toChatMessages(system: string, messages: AiMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [{ role: "system", content: system }];

  for (const message of messages) {
    if (message.role === "assistant") {
      const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
      const calls = message.content.flatMap((block) => (block.type === "tool_call"
        ? [{ id: block.id, type: "function" as const, function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) } }]
        : []));
      out.push({ role: "assistant", content: text || null, ...(calls.length > 0 ? { tool_calls: calls } : {}) });
      continue;
    }

    const results = message.content.filter((block) => block.type === "tool_result");
    for (const result of results) {
      out.push({ role: "tool", tool_call_id: result.toolCallId, content: result.isError ? `ERROR: ${result.content}` : result.content });
    }

    const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
    if (text) out.push({ role: "user", content: text });
  }

  return out;
}

function stopReasonOf(reason: string | undefined, hasCalls: boolean): AiStopReason {
  if (hasCalls || reason === "tool_calls") return "tool_use";
  if (reason === "length") return "max_tokens";
  if (reason === "content_filter") return "refusal";
  return "end";
}

/**
 * OpenAI Chat Completions protocol, used for OpenAI and for local Ollama
 * (`/v1/chat/completions`). Only for users who chose a non-Claude provider.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  constructor(
    readonly id: "openai" | "ollama",
    readonly model: string,
    private readonly baseUrl: string,
    private readonly options: { apiKey?: string | undefined; fetch?: Fetch; timeoutMs?: number } = {},
  ) {}

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    const doFetch = this.options.fetch ?? fetch;
    const body = {
      model: this.model,
      messages: toChatMessages(request.system, request.messages),
      max_tokens: request.maxTokens ?? 8_000,
      ...(request.tools && request.tools.length > 0
        ? { tools: request.tools.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.inputSchema } })) }
        : {}),
      ...(request.responseSchema
        ? { response_format: { type: "json_schema", json_schema: { name: "qualnexa_analysis", schema: request.responseSchema } } }
        : {}),
    };

    let response: Response;

    try {
      response = await doFetch(`${this.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10 * 60_000),
      });
    } catch (error) {
      throw new AiResponseError(
        this.id === "ollama"
          ? `Could not reach Ollama at ${this.baseUrl} (is \`ollama serve\` running?).`
          : `Could not reach ${this.baseUrl}: ${error instanceof Error ? error.message : "network error"}.`,
      );
    }

    const payload = (await response.json().catch(() => ({}))) as ChatResponse;

    if (!response.ok) {
      const detail = payload.error?.message ?? response.statusText;
      throw new AiResponseError(
        response.status === 401 ? "The provider rejected the credentials (check OPENAI_API_KEY)."
          : response.status === 404 ? `Model not found: ${this.model}${this.id === "ollama" ? " (pull it with `ollama pull`)" : ""}.`
            : `The ${this.id} provider returned ${response.status}: ${detail}`,
      );
    }

    const choice = payload.choices?.[0];
    const message = choice?.message ?? {};
    const content: AiContent[] = [];
    const text = stripThinking(message.content ?? "");

    if (text) content.push({ type: "text", text });

    (message.tool_calls ?? []).forEach((call, index) => {
      const raw = call.function?.arguments;
      let input: unknown = {};

      if (typeof raw === "string") {
        try {
          input = raw.trim() ? JSON.parse(raw) : {};
        } catch {
          input = { __invalid_json: raw };
        }
      } else if (raw && typeof raw === "object") {
        input = raw;
      }

      content.push({ type: "tool_call", id: call.id ?? `call_${index}`, name: call.function?.name ?? "", input });
    });

    return {
      content,
      stopReason: stopReasonOf(choice?.finish_reason, content.some((block) => block.type === "tool_call")),
      usage: { inputTokens: payload.usage?.prompt_tokens ?? 0, outputTokens: payload.usage?.completion_tokens ?? 0 },
      model: payload.model ?? this.model,
    };
  }
}
