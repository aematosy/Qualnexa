import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  z,
} from "zod";

import {
  completeStructured,
  runAgent,
  type AgentStep,
} from "./agent-loop.js";

import {
  publicStatus,
  readAiConfig,
} from "./config.js";

import type {
  AiCompletion,
  AiCompletionRequest,
  AiProvider,
} from "./model.js";

import {
  redactSecrets,
} from "./redact.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

/** Replays scripted completions and records every request. */
function scripted(completions: Partial<AiCompletion>[]): AiProvider & { requests: AiCompletionRequest[] } {
  const requests: AiCompletionRequest[] = [];
  let index = 0;

  return {
    id: "ollama",
    model: "test-model",
    requests,
    async complete(request) {
      requests.push({ ...request, messages: structuredClone(request.messages) });
      const next = completions[index++] ?? {};
      return { content: [], stopReason: "end", usage: { inputTokens: 10, outputTokens: 5 }, model: "test-model", ...next };
    },
  };
}

test("secrets are redacted before reaching a provider", () => {
  const text = [
    "Authorization: Bearer abc.def.ghi",
    "password=hunter2 user=ana",
    "{\"apiKey\": \"sk-ant-api03-abcdefghijklmnop\"}",
    "token: ghp_abcdefghijklmnopqrstuvwxyz123456",
    "https://ana:s3cret@db.internal/x",
  ].join("\n");

  const redacted = redactSecrets(text);
  for (const secret of ["abc.def.ghi", "hunter2", "sk-ant-api03", "ghp_abcdef", "s3cret"]) {
    assert.ok(!redacted.includes(secret), `${secret} leaked: ${redacted}`);
  }
  assert.ok(redacted.includes("Authorization: Bearer [REDACTED]"));
  assert.ok(redacted.includes("user=ana"));
});

test("configuration: defaults, missing pieces and a status without secrets", () => {
  const anthropic = readAiConfig({ ANTHROPIC_API_KEY: "sk-ant-secret", XDG_CONFIG_HOME: "/nonexistent" });
  assert.deepEqual([anthropic.provider, anthropic.model, anthropic.ready, anthropic.effort], ["anthropic", "claude-opus-5-5", true, "high"]);
  assert.ok(!JSON.stringify(publicStatus(anthropic)).includes("sk-ant-secret"));

  const noCredentials = readAiConfig({ XDG_CONFIG_HOME: "/nonexistent" });
  assert.equal(noCredentials.ready, false);
  assert.match(noCredentials.detail, /Settings → AI/);

  const ollama = readAiConfig({ QUALNEXA_AI_PROVIDER: "ollama" });
  assert.deepEqual([ollama.ready, ollama.model], [false, undefined]);
  const ollamaReady = readAiConfig({ QUALNEXA_AI_PROVIDER: "ollama", QUALNEXA_AI_MODEL: "qwen3:14b" });
  assert.deepEqual([ollamaReady.ready, ollamaReady.baseUrl, publicStatus(ollamaReady).external], [true, "http://127.0.0.1:11434/v1", false]);

  assert.equal(readAiConfig({ QUALNEXA_AI_PROVIDER: "openai", QUALNEXA_AI_MODEL: "m" }).ready, false);
});

test("the agent loop runs validated tools, returns errors to the model and keeps native content", async () => {
  const provider = scripted([
    {
      stopReason: "tool_use",
      native: [{ type: "thinking", thinking: "" }],
      content: [
        { type: "tool_call", id: "a", name: "get_execution", input: { id: "e1" } },
        { type: "tool_call", id: "b", name: "get_execution", input: { id: 3 } },
        { type: "tool_call", id: "c", name: "nope", input: {} },
      ],
    },
    { stopReason: "end", content: [{ type: "text", text: "e1 failed on login." }] },
  ]);

  const steps: AgentStep[] = [];
  const result = await runAgent(provider, { workspace: INITIAL_WORKSPACE,
    system: "s",
    messages: [{ role: "user", content: [{ type: "text", text: "what failed?" }] }],
    tools: [{
      definition: { name: "get_execution", description: "d", inputSchema: { type: "object" } },
      input: z.object({ id: z.string() }),
      run: async ({ id }) => ({ id, status: "FAILED" }),
    }],
    onStep: (step) => steps.push(step),
  });

  assert.equal(result.answer, "e1 failed on login.");
  assert.deepEqual(result.steps.map((step) => [step.tool, step.ok]), [["get_execution", true], ["get_execution", false], ["nope", false]]);
  assert.equal(steps.length, 3, "every step is also reported live");
  assert.deepEqual(result.usage, { inputTokens: 20, outputTokens: 10 });

  const second = provider.requests[1];
  assert.equal(second?.messages[1]?.nativeProvider, "ollama");
  const results = second?.messages[2]?.content ?? [];
  assert.deepEqual(results.map((block) => (block.type === "tool_result" ? [block.toolCallId, block.isError ?? false] : null)), [["a", false], ["b", true], ["c", true]]);
});

test("the agent loop stops at its iteration limit", async () => {
  const loop = { stopReason: "tool_use" as const, content: [{ type: "tool_call" as const, id: "x", name: "t", input: {} }] };
  const provider = scripted([loop, loop, loop]);
  await assert.rejects(
    runAgent(provider, { workspace: INITIAL_WORKSPACE, system: "s", messages: [], maxIterations: 2, tools: [{ definition: { name: "t", description: "", inputSchema: {} }, input: z.object({}), run: async () => "ok" }] }),
    /did not finish within 2 steps/,
  );
});

test("structured answers are validated and retried once", async () => {
  const schema = z.object({ verdict: z.enum(["PRODUCT_BUG", "TEST_BUG"]) });
  const provider = scripted([
    { content: [{ type: "text", text: "<think>hmm</think>```json\n{\"verdict\": \"MAYBE\"}\n```" }] },
    { content: [{ type: "text", text: "{\"verdict\": \"TEST_BUG\"}" }] },
  ]);

  const result = await completeStructured(provider, { system: "s", prompt: "p", schema, jsonSchema: { type: "object" } });
  assert.equal(result.value.verdict, "TEST_BUG");
  assert.match(JSON.stringify(provider.requests[1]?.messages.at(-1)), /does not match the required JSON schema/);

  const failing = scripted([{ content: [{ type: "text", text: "nope" }] }, { content: [{ type: "text", text: "still nope" }] }]);
  await assert.rejects(completeStructured(failing, { system: "s", prompt: "p", schema, jsonSchema: {} }), /did not return a valid analysis/);
});

test("the briefing health score comes from real rates, not from the model", async () => {
  const { healthScore } = await import("./agents/analysis-agents.js");
  const base = { kpis: { testPassRate: 0.9, passRate: 0.8, errorRate: 0.1 }, flakyTests: [{}, {}] } as never;
  // (0.9*0.4 + 0.8*0.4 + 0.9*0.2) * 100 = 86, minus 2 unstable tests * 2 = 82
  assert.equal(healthScore(base), 82);
  assert.equal(healthScore({ kpis: { testPassRate: null, passRate: null, errorRate: null }, flakyTests: [] } as never), null);
});
