import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  AnthropicProvider,
} from "./anthropic-provider.js";

import {
  CopilotProvider,
} from "./copilot-provider.js";

import {
  OpenAiCompatibleProvider,
} from "./openai-compatible-provider.js";

import type {
  AiMessage,
} from "../../core/ai/model.js";

const conversation: AiMessage[] = [
  { role: "user", content: [{ type: "text", text: "what failed?" }] },
  {
    role: "assistant",
    nativeProvider: "anthropic",
    native: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "tool_use", id: "t1", name: "list", input: {} }],
    content: [{ type: "tool_call", id: "t1", name: "list", input: {} }],
  },
  { role: "user", content: [{ type: "tool_result", toolCallId: "t1", content: "[]", isError: false }] },
];

test("Claude: native blocks replayed, tools and structured output mapped, fallbacks enabled", async () => {
  const sent: any[] = [];
  const provider = new AnthropicProvider("claude-opus-5-5", "high", {
    messages: {
      stream: undefined as never,
      create: (async (params: unknown) => {
        sent.push(params);
        return {
          model: "claude-opus-5-5",
          stop_reason: "end_turn",
          usage: { input_tokens: 100, output_tokens: 20 },
          content: [{ type: "thinking", thinking: "" }, { type: "text", text: "Nothing failed." }],
        };
      }) as never,
    },
  });

  const completion = await provider.complete({
    system: "sys",
    messages: conversation,
    tools: [{ name: "list", description: "d", inputSchema: { type: "object", properties: {} } }],
    responseSchema: { type: "object" },
  });

  const request = sent[0];
  assert.equal(request.model, "claude-opus-5-5");
  assert.deepEqual(request.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(request.fallbacks, "default");
  assert.deepEqual(request.output_config, { effort: "high", format: { type: "json_schema", schema: { type: "object" } } });
  assert.equal(request.messages[1].content[0].type, "thinking", "thinking block replayed unchanged");
  assert.deepEqual(request.messages[2].content[0], { type: "tool_result", tool_use_id: "t1", content: "[]", is_error: false });
  assert.equal(request.tools[0].input_schema.type, "object");

  assert.deepEqual(completion.content, [{ type: "text", text: "Nothing failed." }]);
  assert.deepEqual([completion.stopReason, completion.usage.inputTokens], ["end", 100]);
});

test("Claude: models without fallbacks get no fallback parameter; refusals are surfaced", async () => {
  const sent: any[] = [];
  const provider = new AnthropicProvider("claude-haiku-5-5", "low", {
    messages: { stream: undefined as never, create: (async (params: unknown) => { sent.push(params); return { model: "claude-haiku-5-5", stop_reason: "refusal", usage: { input_tokens: 1, output_tokens: 0 }, content: [] }; }) as never },
  });
  const completion = await provider.complete({ system: "s", messages: [{ role: "user", content: [{ type: "text", text: "x" }] }] });
  assert.equal(sent[0].fallbacks, undefined);
  assert.equal(completion.stopReason, "refusal");
});

test("OpenAI-compatible (Ollama): messages, tools, schema and tool calls are mapped", async () => {
  const sent: any[] = [];
  const fakeFetch = (async (url: string, init: { body: string; headers: Record<string, string> }) => {
    sent.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return new Response(JSON.stringify({
      model: "qwen3:14b",
      choices: [{ finish_reason: "tool_calls", message: { content: "<think>plan</think>", tool_calls: [{ id: "c1", function: { name: "get_execution", arguments: "{\"id\":\"e1\"}" } }] } }],
      usage: { prompt_tokens: 40, completion_tokens: 8 },
    }), { status: 200 });
  }) as unknown as typeof fetch;

  const provider = new OpenAiCompatibleProvider("ollama", "qwen3:14b", "http://127.0.0.1:11434/v1/", { fetch: fakeFetch });
  const completion = await provider.complete({
    system: "sys",
    messages: conversation,
    tools: [{ name: "get_execution", description: "d", inputSchema: { type: "object" } }],
    responseSchema: { type: "object" },
  });

  const request = sent[0];
  assert.equal(request.url, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(request.headers.Authorization, undefined);
  assert.deepEqual(request.body.messages.map((message: any) => message.role), ["system", "user", "assistant", "tool"]);
  assert.equal(request.body.messages[2].tool_calls[0].function.name, "list");
  assert.equal(request.body.tools[0].function.name, "get_execution");
  assert.equal(request.body.response_format.type, "json_schema");

  assert.deepEqual(completion.content, [{ type: "tool_call", id: "c1", name: "get_execution", input: { id: "e1" } }]);
  assert.deepEqual([completion.stopReason, completion.usage.outputTokens], ["tool_use", 8]);
});

test("OpenAI-compatible: HTTP errors become clear messages", async () => {
  const notFound = (async () => new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 })) as unknown as typeof fetch;
  await assert.rejects(new OpenAiCompatibleProvider("ollama", "nope", "http://x/v1", { fetch: notFound }).complete({ system: "s", messages: [] }), /ollama pull/);

  const down = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
  await assert.rejects(new OpenAiCompatibleProvider("ollama", "m", "http://x/v1", { fetch: down }).complete({ system: "s", messages: [] }), /ollama serve/);
});

test("OpenAI-compatible: the answer arrives while it is written, with its calls and their signature", async () => {
  const chunks = [
    { model: "gemini-x", choices: [{ delta: { content: "Let me " } }] },
    { choices: [{ delta: { content: "look." } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", extra_content: { google: { thought_signature: "sig" } }, function: { name: "list", arguments: "{\"a\"" } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ":1}" } }] }, finish_reason: "tool_calls" }] },
    { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
  ];
  const text = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
  const sent: any[] = [];
  const provider = new OpenAiCompatibleProvider("gemini", "gemini-x", "https://ai.test/v1", {
    apiKey: "k",
    fetch: (async (_url: unknown, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      const bytes = new TextEncoder().encode(text);
      // Cut anywhere, as the network does.
      return new Response(new ReadableStream({ start(controller) { for (let at = 0; at < bytes.length; at += 17) controller.enqueue(bytes.slice(at, at + 17)); controller.close(); } }), { headers: { "content-type": "text/event-stream" } });
    }) as never,
  });
  const pieces: string[] = [];
  const completion = await provider.complete({ system: "s", messages: [{ role: "user", content: [{ type: "text", text: "x" }] }], onText: (piece) => pieces.push(piece) });
  assert.equal(sent[0].stream, true);
  assert.deepEqual(pieces, ["Let me ", "look."]);
  assert.deepEqual([completion.stopReason, completion.usage.inputTokens], ["tool_use", 7]);
  assert.deepEqual(completion.content.at(-1), { type: "tool_call", id: "c1", name: "list", input: { a: 1 } });

  await provider.complete({ system: "s", onText: () => undefined, messages: [{ role: "user", content: [{ type: "text", text: "x" }] }, { role: "assistant", content: completion.content, native: completion.native, nativeProvider: "gemini" }] });
  assert.equal(sent[1].messages[2].tool_calls[0].extra_content.google.thought_signature, "sig");
});

test("GitHub Copilot: only the tools of Qualnexa, the text as it comes, and its session is deleted", async () => {
  const seen: any = { deleted: [] };
  const client = {
    createSession: async (config: any) => {
      seen.config = config;
      const on = new Map<string, (event: any) => void>();
      return {
        sessionId: "s1", on: (name: string, listener: any) => on.set(name, listener), abort: async () => undefined, disconnect: async () => undefined,
        sendAndWait: async ({ prompt }: { prompt: string }) => {
          seen.prompt = prompt;
          seen.result = await config.tools[0].handler({ a: 1 });
          on.get("assistant.message_delta")?.({ data: { deltaContent: "Done" } });
          on.get("assistant.usage")?.({ data: { inputTokens: 5, outputTokens: 2, model: "gpt-x" } });
          return { data: { content: "Done" } };
        },
      };
    },
    deleteSession: async (id: string) => { seen.deleted.push(id); }, listModels: async () => [], stop: async () => [],
  };
  const provider = new CopilotProvider("auto", "github_pat_test", async () => client as never);
  const pieces: string[] = [];
  const completion = await provider.converse(
    { system: "Only Qualnexa", messages: [{ role: "user", content: [{ type: "text", text: "First" }] }, { role: "assistant", content: [{ type: "text", text: "Yes" }] }, { role: "user", content: [{ type: "text", text: "Second" }] }], tools: [{ name: "list", description: "d", inputSchema: { type: "object" } }], onText: (piece) => pieces.push(piece) },
    async (name, input) => ({ content: `${name} ${JSON.stringify(input)}`, isError: false }),
  );
  assert.deepEqual(seen.config.availableTools, ["custom:list"]);
  assert.deepEqual(seen.config.systemMessage, { mode: "replace", content: "Only Qualnexa" });
  assert.deepEqual(seen.config.onPermissionRequest(), { kind: "reject" });
  assert.equal(seen.result.textResultForLlm, 'list {"a":1}');
  assert.match(seen.prompt, /User: First[\s\S]*You: Yes[\s\S]*Second$/);
  assert.deepEqual([pieces, completion.usage, completion.model, seen.deleted], [["Done"], { inputTokens: 5, outputTokens: 2 }, "gpt-x", ["s1"]]);
});

test("Gemini is asked to reason little, and asked again without it if the model refuses", async () => {
  const bodies: Record<string, unknown>[] = [];
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const provider = new OpenAiCompatibleProvider("gemini", "gemini-x", "https://example.test", {
    apiKey: "k", reasoning: "low",
    fetch: (async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      bodies.push(body);
      return body.reasoning_effort ? reply(400, { error: { message: "Thinking level is not supported" } }) : reply(200, { choices: [{ message: { content: "OK" }, finish_reason: "stop" }] });
    }) as typeof fetch,
  });
  const ask = () => provider.complete({ system: "s", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] });
  await ask();
  await ask();
  assert.deepEqual(bodies.map((body) => body.reasoning_effort), ["low", undefined, undefined]);
});

test("in a chat Gemini reasons as little as its model allows", async () => {
  const seen: unknown[] = [];
  const provider = (accepted: string[]) => new OpenAiCompatibleProvider("gemini", "gemini-x", "https://example.test", {
    apiKey: "k", reasoning: "low",
    fetch: (async (_url: unknown, init: RequestInit) => {
      const { reasoning_effort: effort } = JSON.parse(String(init.body)) as { reasoning_effort?: string };
      seen.push(effort);
      const ok = accepted.includes(effort ?? "");
      return new Response(JSON.stringify(ok ? { choices: [{ message: { content: "OK" }, finish_reason: "stop" }] } : [{ error: { message: "Invalid value" } }]), { status: ok ? 200 : 400, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
  });
  const ask = (from: OpenAiCompatibleProvider, quick: boolean) => from.complete({ system: "s", quick, messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] });
  await ask(provider(["minimal"]), true);
  const strict = provider(["low"]);
  await ask(strict, true);
  await ask(strict, true);
  await ask(strict, false);
  assert.deepEqual(seen, ["minimal", "minimal", "low", "low", "low"]);
});
