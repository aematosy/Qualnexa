import {
  outboundFetch,
} from "../../core/net/outbound-fetch.js";

import type {
  StructuredSupport,
} from "../../core/ai/provider-catalog.js";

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
  tool_calls?: RawToolCall[];
}

/** A call as the provider wrote it. Gemini adds a signature that must come back untouched. */
interface RawToolCall { id?: string; index?: number; function?: { name?: string; arguments?: string | Record<string, unknown> }; [extra: string]: unknown }

interface ChatChunk {
  model?: string;
  choices?: { finish_reason?: string | null; delta?: { content?: string | null; tool_calls?: RawToolCall[] } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string } | string;
}

interface ChatResponse {
  model?: string;
  choices?: {
    finish_reason?: string;
    message?: {
      content?: string | null;
      tool_calls?: RawToolCall[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

class FormatRejected extends Error {}
class ReasoningRejected extends Error {}

/** Joins the pieces of an answer that arrives while it is written. */
async function readStream(response: Response, onText: (piece: string) => void): Promise<ChatResponse> {
  const calls: RawToolCall[] = [];
  const result: ChatResponse = {};
  let text = "";
  let finish: string | undefined;
  let pending = "";
  const decoder = new TextDecoder();

  const take = (line: string) => {
    const data = line.startsWith("data:") ? line.slice(5).trim() : "";
    if (!data || data === "[DONE]") return;
    let chunk: ChatChunk;
    try { chunk = JSON.parse(data) as ChatChunk; } catch { return; }
    if (chunk.error) throw new AiResponseError(`The provider stopped the answer: ${typeof chunk.error === "string" ? chunk.error : chunk.error.message ?? "unknown error"}`);
    if (chunk.model) result.model = chunk.model;
    if (chunk.usage) result.usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) finish = choice.finish_reason;
    if (choice.delta?.content) {
      text += choice.delta.content;
      onText(choice.delta.content);
    }
    for (const piece of choice.delta?.tool_calls ?? []) {
      // Some providers send each call whole and without its position.
      const position = piece.index ?? (piece.id ? calls.length : Math.max(0, calls.length - 1));
      const { index: _index, function: fn, ...rest } = piece;
      const current = calls[position] ??= { function: { name: "", arguments: "" } };
      Object.assign(current, Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined && value !== null && value !== "")));
      const target = current.function as { name: string; arguments: string | Record<string, unknown> };
      if (fn?.name) target.name = fn.name;
      if (typeof fn?.arguments === "string") target.arguments = `${typeof target.arguments === "string" ? target.arguments : ""}${fn.arguments}`;
      else if (fn?.arguments) target.arguments = fn.arguments;
    }
  };

  for await (const bytes of response.body ?? []) {
    pending += decoder.decode(bytes as Uint8Array, { stream: true });
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? "";
    lines.forEach(take);
  }
  take(pending);

  if (!finish && !text && calls.length === 0) throw new AiResponseError("The provider closed the connection before answering.");
  const tool_calls = calls.filter(Boolean);
  return { ...result, choices: [{ ...(finish ? { finish_reason: finish } : {}), message: { content: text, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }] };
}

/** Reasoning models served by Ollama may return their thoughts inline. */
function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

function toChatMessages(system: string, messages: AiMessage[], provider: string): ChatMessage[] {
  const out: ChatMessage[] = [{ role: "system", content: system }];

  for (const message of messages) {
    if (message.role === "assistant") {
      if (message.native && message.nativeProvider === provider) {
        out.push(message.native as ChatMessage);
        continue;
      }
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

export interface OpenAiCompatibleOptions {
  apiKey?: string | undefined;
  fetch?: Fetch;
  timeoutMs?: number;
  /** How the provider returns structured answers (from the provider catalog). */
  structured?: StructuredSupport;
  /** `bearer` (default) or Azure's `api-key` header. */
  auth?: "bearer" | "api-key";
  /** Full URL of the chat completions endpoint (Azure deployments); default `<baseUrl>/chat/completions`. */
  endpoint?: string | undefined;
  /** Human name for messages (e.g. "Google Gemini"). */
  label?: string;
  /** How much the model reasons before it answers; its own default if not given. */
  reasoning?: "low" | undefined;
}

type Format = StructuredSupport;

function schemaInstructions(schema: Record<string, unknown>): string {
  return `\n\nAnswer with a single JSON object, no prose and no code fences, that follows this JSON Schema:\n${JSON.stringify(schema)}`;
}

/** The provider rejected the structured-output format (not the request itself). */
function isFormatRejection(status: number, detail: string): boolean {
  return status === 400 && /response_format|json_schema|structured|schema/i.test(detail);
}

function isToolRejection(status: number, detail: string): boolean {
  return (status === 400 || status === 404 || status === 422) && /tool|function call|function_call/i.test(detail);
}

/**
 * OpenAI Chat Completions protocol, used by every provider of the catalog
 * except Claude (OpenAI, Gemini, GitHub Models, Azure OpenAI, OpenRouter,
 * Groq, Mistral, DeepSeek, xAI, Ollama, LM Studio, custom servers).
 */
export class OpenAiCompatibleProvider implements AiProvider {
  constructor(
    readonly id: string,
    readonly model: string,
    private readonly baseUrl: string,
    private readonly options: OpenAiCompatibleOptions = {},
  ) {
    this.reasoning = options.reasoning;
  }

  private reasoning: "low" | undefined;
  /** Only some models of the provider reason this little. */
  private minimal = true;

  private effort(request: AiCompletionRequest): "minimal" | "low" | undefined {
    return this.reasoning && request.quick && this.minimal ? "minimal" : this.reasoning;
  }

  private get label(): string {
    return this.options.label ?? this.id;
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    try {
      return await this.answer(request);
    } catch (error) {
      // Not every model of the provider lets this be chosen.
      if (!(error instanceof ReasoningRejected)) throw error;
      if (this.effort(request) === "minimal") this.minimal = false;
      else this.reasoning = undefined;
      return this.complete(request);
    }
  }

  private async answer(request: AiCompletionRequest): Promise<AiCompletion> {
    const format: Format = this.options.structured ?? "json_schema";

    try {
      return await this.send(request, format);
    } catch (error) {
      // Some models of multi-model providers do not accept JSON Schema: retry once in JSON mode.
      if (error instanceof FormatRejected && format === "json_schema") {
        console.warn(`${this.label} rejected JSON Schema output for ${this.model}; retrying in JSON mode.`);
        return this.send(request, "json_object");
      }
      if (error instanceof FormatRejected) throw new AiResponseError(error.message);
      throw error;
    }
  }

  private async send(request: AiCompletionRequest, format: Format): Promise<AiCompletion> {
    const doFetch = this.options.fetch ?? outboundFetch;
    const schema = request.responseSchema;
    const system = schema && format !== "json_schema" ? `${request.system}${schemaInstructions(schema)}` : request.system;
    const hasTools = Boolean(request.tools && request.tools.length > 0);
    const effort = this.effort(request);
    const body = {
      ...(this.options.auth === "api-key" ? {} : { model: this.model }),
      messages: toChatMessages(system, request.messages, this.id),
      // The current models of OpenAI refuse the earlier name.
      [this.id === "openai" || this.id === "azure-openai" ? "max_completion_tokens" : "max_tokens"]: request.maxTokens ?? 8_000,
      ...(effort ? { reasoning_effort: effort } : {}),
      ...(request.onText ? { stream: true, ...(this.id === "mistral" ? {} : { stream_options: { include_usage: true } }) } : {}),
      ...(hasTools
        ? { tools: (request.tools ?? []).map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.inputSchema } })) }
        : {}),
      ...(schema && format === "json_schema"
        ? { response_format: { type: "json_schema", json_schema: { name: "qualnexa_analysis", schema } } }
        : schema && format === "json_object"
          ? { response_format: { type: "json_object" } }
          : {}),
    };

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.options.apiKey) {
      if (this.options.auth === "api-key") headers["api-key"] = this.options.apiKey;
      else headers.Authorization = `Bearer ${this.options.apiKey}`;
    }

    let response: Response;

    try {
      response = await doFetch(this.options.endpoint ?? `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.any([AbortSignal.timeout(this.options.timeoutMs ?? 10 * 60_000), ...(request.signal ? [request.signal] : [])]),
      });
    } catch (error) {
      request.signal?.throwIfAborted();
      throw new AiResponseError(
        this.id === "ollama"
          ? `Could not reach Ollama at ${this.baseUrl} (is \`ollama serve\` running?).`
          : this.id === "lmstudio"
            ? `Could not reach LM Studio at ${this.baseUrl} (start its local server).`
            : `Could not reach ${this.label} at ${this.baseUrl}: ${error instanceof Error ? error.message : "network error"}.`,
      );
    }

    const streamed = response.ok && request.onText && response.headers.get("content-type")?.includes("text/event-stream");
    const payload = streamed && request.onText
      ? await readStream(response, request.onText)
      : (await response.json().catch(() => ({}))) as ChatResponse;

    if (!response.ok) {
      // Gemini may send its error inside a list.
      const failure = (Array.isArray(payload) ? (payload as ChatResponse[])[0] : payload)?.error;
      const detail = (typeof failure === "object" ? failure?.message : undefined) ?? response.statusText;
      if (effort && response.status === 400 && (effort === "minimal" || /reasoning|thinking/i.test(detail))) throw new ReasoningRejected(detail);
      if (schema && isFormatRejection(response.status, detail)) throw new FormatRejected(`${this.label} does not accept structured output for ${this.model}: ${detail}`);
      if (hasTools && isToolRejection(response.status, detail)) {
        throw new AiResponseError(`The model ${this.model} of ${this.label} does not support tools, which Ask Qualnexa needs: choose another model in Settings → AI provider.`);
      }
      throw new AiResponseError(
        response.status === 401 || response.status === 403 ? `${this.label} rejected the credentials (${response.status}): check the API key in Settings → AI provider.`
          : response.status === 404 ? `Model not found: ${this.model}${this.id === "ollama" ? " (pull it with `ollama pull`)" : ""}.`
            : response.status === 429 ? `${this.label} is rate limiting the requests (429): ${detail}`
              : `${this.label} returned ${response.status}: ${detail}`,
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

    const rawCalls = (message.tool_calls ?? []).map((call, index) => ({ ...call, id: call.id ?? `call_${index}`, type: "function" }));

    return {
      content,
      ...(rawCalls.length > 0 ? { native: { role: "assistant", content: text || null, tool_calls: rawCalls } } : {}),
      stopReason: stopReasonOf(choice?.finish_reason, content.some((block) => block.type === "tool_call")),
      usage: { inputTokens: payload.usage?.prompt_tokens ?? 0, outputTokens: payload.usage?.completion_tokens ?? 0 },
      model: payload.model ?? this.model,
    };
  }
}
