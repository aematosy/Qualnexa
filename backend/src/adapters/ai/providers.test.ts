import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  AnthropicProvider,
} from "./anthropic-provider.js";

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
    messages: { create: (async (params: unknown) => { sent.push(params); return { model: "claude-haiku-5-5", stop_reason: "refusal", usage: { input_tokens: 1, output_tokens: 0 }, content: [] }; }) as never },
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
