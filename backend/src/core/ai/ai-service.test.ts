import {
  providerEntry,
  type ProviderEntry,
} from "./provider-catalog.js";

import assert from "node:assert/strict";

import {
  afterEach,
  test,
} from "node:test";

import {
  useTempDatabase,
} from "../../test-support/temp-database.js";

import {
  resetExecutionMemory,
  saveExecutionJob,
} from "../execution/execution-store.js";

import {
  appendLogEntries,
  resetLogMemory,
} from "../execution/execution-log-store.js";

import type {
  ExecutionJob,
} from "../execution/model.js";

import {
  AiNotConfiguredError,
  AiRequestError,
  AiService,
} from "./ai-service.js";

import {
  getAnalysis,
  getConversation,
  INTERRUPTED_AI_MESSAGE,
  recoverInterruptedAiWork,
  saveAnalysis,
} from "./ai-store.js";

import type {
  AiCompletion,
  AiCompletionRequest,
  AiProvider,
} from "./model.js";

import type {
  AiConfig,
} from "./config.js";

let current: ReturnType<typeof useTempDatabase> | undefined;

afterEach(() => {
  resetExecutionMemory();
  resetLogMemory();
  current?.dispose();
  current = undefined;
});

const readyConfig: AiConfig = { provider: "ollama", model: "fake", baseUrl: "x", effort: "high", apiKey: undefined, entry: providerEntry("ollama") as ProviderEntry, ready: true, detail: "" };

function fakeProvider(completions: Partial<AiCompletion>[], requests: AiCompletionRequest[] = []): AiProvider {
  let index = 0;
  return {
    id: "ollama",
    model: "fake",
    async complete(request) {
      requests.push(structuredClone(request));
      return { content: [], stopReason: "end", usage: { inputTokens: 100, outputTokens: 20 }, model: "fake", ...(completions[index++] ?? {}) };
    },
  };
}

async function until<T>(read: () => T, done: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("timed out");
}

function failedJob(): ExecutionJob {
  return {
    id: "exec-1", planId: "p", projectId: "proj", projectName: "pytest-demo", frameworks: ["Pytest"],
    status: "FAILED", lifecycleStatus: "COMPLETED", trigger: "MANUAL", artifacts: [],
    command: "python -m pytest --password=hunter2",
    result: {
      total: 2, passed: 1, failed: 1, skipped: 0, flaky: 0, source: "junit-xml",
      tests: [
        { id: "t1", name: "test_negative", suite: "tests.test_cart", status: "FAILED", tags: [], catalogTestId: "tests/test_cart.py::test_negative" },
        { id: "t2", name: "test_total", suite: "tests.test_cart", status: "PASSED", tags: [] },
      ],
      failures: [{ testId: "t1", testName: "test_negative", suite: "tests.test_cart", category: "ASSERTION", message: "assert -1 >= 0", stacktrace: "def test_negative():\n>   assert total([-1]) >= 0" }],
    },
  };
}

const triageAnswer = JSON.stringify({
  summary: "One assertion fails because total() accepts negative prices.",
  risk: "MEDIUM",
  findings: [{ test: "test_negative", catalogTestId: "tests/test_cart.py::test_negative", verdict: "PRODUCT_BUG", confidence: 1.4, rootCause: "total() does not reject negative prices.", evidence: ["assert -1 >= 0"], suggestedFix: "Validate prices in total().", owner: "DEVELOPMENT" }],
  nextSteps: ["Fix total()"],
});

test("execution triage runs in the background, with redacted context, and is stored", async () => {
  current = useTempDatabase();
  saveExecutionJob(failedJob());
  appendLogEntries("exec-1", [{ stream: "stdout", text: "Authorization: Bearer abc.def.ghi" }, { stream: "stdout", text: "1 failed, 1 passed" }]);

  const requests: AiCompletionRequest[] = [];
  const service = new AiService(() => readyConfig, () => fakeProvider([{ content: [{ type: "text", text: triageAnswer }] }], requests));

  const started = service.startExecutionTriage("exec-1");
  assert.equal(started.status, "RUNNING");

  const finished = await until(() => getAnalysis(started.id), (record) => record?.status !== "RUNNING");
  assert.equal(finished?.status, "COMPLETED", finished?.error);
  const result = finished?.result as { findings: { verdict: string; confidence: number }[] };
  assert.deepEqual([result.findings[0]?.verdict, result.findings[0]?.confidence], ["PRODUCT_BUG", 1]);
  assert.deepEqual(finished?.usage, { inputTokens: 100, outputTokens: 20 });

  const prompt = JSON.stringify(requests[0]?.messages);
  assert.ok(prompt.includes("assert -1 >= 0") && prompt.includes("1 failed, 1 passed"));
  assert.ok(!prompt.includes("hunter2") && !prompt.includes("abc.def.ghi"), "secrets must be redacted");
  assert.ok(requests[0]?.responseSchema, "structured output requested");

  assert.equal(service.latest("execution", ["exec-1"])[0]?.id, started.id);
});

test("requests that cannot be analyzed fail fast and nothing is stored", () => {
  current = useTempDatabase();
  const service = new AiService(() => readyConfig, () => fakeProvider([]));
  assert.throws(() => service.startFlakyAnalysis(7, 0), /No unstable tests/);
  assert.throws(() => service.startBriefing(7, 0), /No executions/);

  saveExecutionJob({ ...failedJob(), id: "ok", status: "PASSED" });
  assert.throws(() => service.startExecutionTriage("ok"), AiRequestError);
  assert.throws(() => service.startExecutionTriage("missing"), /not found/);

  const notConfigured = new AiService(() => ({ ...readyConfig, ready: false, detail: "Set QUALNEXA_AI_MODEL" }), () => { throw new AiNotConfiguredError("Set QUALNEXA_AI_MODEL"); });
  saveExecutionJob(failedJob());
  assert.throws(() => notConfigured.startExecutionTriage("exec-1"), AiNotConfiguredError);
  assert.deepEqual(notConfigured.latest("execution", ["exec-1"]), []);
});

test("the assistant answers with tools, keeps the trace and continues the conversation", async () => {
  current = useTempDatabase();
  saveExecutionJob(failedJob());

  const requests: AiCompletionRequest[] = [];
  const provider = fakeProvider([
    { stopReason: "tool_use", content: [{ type: "tool_call", id: "c1", name: "list_executions", input: { statuses: ["FAILED"], limit: 5 } }] },
    { content: [{ type: "text", text: "pytest-demo failed in exec-1 (test_negative)." }] },
    { content: [{ type: "text", text: "It is a product bug." }] },
  ], requests);
  const service = new AiService(() => readyConfig, () => provider);

  const conversation = service.ask("¿Qué falló?");
  const first = await until(() => getConversation(conversation.id), (value) => value?.status === "IDLE");
  const [turn] = first?.turns ?? [];
  assert.equal(turn?.status, "COMPLETED", turn?.error);
  assert.equal(turn?.answer, "pytest-demo failed in exec-1 (test_negative).");
  assert.deepEqual(turn?.steps.map((step) => [step.tool, step.ok]), [["list_executions", true]]);
  assert.match(turn?.steps[0]?.summary ?? "", /exec-1/);

  service.ask("¿Y por qué?", conversation.id);
  const second = await until(() => getConversation(conversation.id), (value) => value?.status === "IDLE" && value.turns.length === 2);
  assert.equal(second?.turns[1]?.answer, "It is a product bug.");
  // The second turn carries the whole first exchange (question, tool call, result, answer).
  assert.equal(requests[2]?.messages.length, 5);
});

test("work left running by a previous backend is marked FAILED at startup", () => {
  current = useTempDatabase();
  saveAnalysis({ id: "a1", kind: "execution", subject: "x", status: "RUNNING", createdAt: new Date().toISOString(), provider: "ollama", model: "m" });
  assert.equal(recoverInterruptedAiWork(), 1);
  assert.deepEqual([getAnalysis("a1")?.status, getAnalysis("a1")?.error], ["FAILED", INTERRUPTED_AI_MESSAGE]);
});
