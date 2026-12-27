import assert from "node:assert/strict";
import { test } from "node:test";

import { chatModels, suggestedModel } from "./ai-models.ts";

const options = (...ids: string[]) => ids.map((id) => ({ id }));

test("only models that can talk are offered, and the newest general one is proposed", () => {
  const openai = chatModels(options("dall-e-3", "gpt-4.1", "gpt-5.2", "gpt-5.2-mini", "gpt-realtime", "text-embedding-3-small", "tts-1", "whisper-1"));
  assert.deepEqual(openai.map((model) => model.id), ["gpt-4.1", "gpt-5.2", "gpt-5.2-mini"]);
  assert.equal(suggestedModel("openai", openai), "gpt-5.2");
  assert.equal(suggestedModel("openai", openai, "gpt-4.1"), "gpt-4.1");
  assert.equal(suggestedModel("gemini", options("gemini-2.5-flash", "gemini-3-flash", "gemini-3-pro")), "gemini-3-flash");
  assert.equal(suggestedModel("anthropic", options("claude-a", "claude-b"), undefined, "claude-b"), "claude-b");
  assert.equal(suggestedModel("other", options("only-embed")), "only-embed");
  assert.equal(chatModels(options("only-embed")).length, 1);
});
