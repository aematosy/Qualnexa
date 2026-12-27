import {
  saveProject,
} from "../project/project-store.js";

import type {
  ProjectManifest,
} from "../project/model.js";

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

import {
  aiChoices,
  readProviderConfig,
  type AiConfig,
} from "./config.js";
import { INITIAL_WORKSPACE } from "../workspaces/workspace.js";

const OWNER = { workspace: INITIAL_WORKSPACE, owner: true };

let current: Awaited<ReturnType<typeof useTempDatabase>> | undefined;

afterEach(async () => {
  resetExecutionMemory();
  resetLogMemory();
  await current?.dispose();
  current = undefined;
});

const readyConfig: AiConfig = { provider: "ollama", model: "fake", baseUrl: "x", effort: "high", apiKey: undefined, ownKeys: false, entry: providerEntry("ollama") as ProviderEntry, ready: true, detail: "" };

function fakeProvider(completions: Partial<AiCompletion>[], requests: AiCompletionRequest[] = []): AiProvider {
  let index = 0;
  return {
    id: "ollama",
    model: "fake",
    async complete(request) {
      requests.push({ ...request, messages: structuredClone(request.messages) });
      return { content: [], stopReason: "end", usage: { inputTokens: 100, outputTokens: 20 }, model: "fake", ...(completions[index++] ?? {}) };
    },
  };
}

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await read();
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
  current = await useTempDatabase();
  await saveExecutionJob(failedJob());
  appendLogEntries("exec-1", [{ stream: "stdout", text: "Authorization: Bearer abc.def.ghi" }, { stream: "stdout", text: "1 failed, 1 passed" }]);

  const requests: AiCompletionRequest[] = [];
  const service = new AiService(() => readyConfig, () => fakeProvider([{ content: [{ type: "text", text: triageAnswer }] }], requests));

  const started = await service.startExecutionTriage(INITIAL_WORKSPACE, "exec-1");
  assert.equal(started.status, "RUNNING");

  const finished = await until(() => getAnalysis(INITIAL_WORKSPACE, started.id), (record) => record?.status !== "RUNNING");
  assert.equal(finished?.status, "COMPLETED", finished?.error);
  const result = finished?.result as { findings: { verdict: string; confidence: number }[] };
  assert.deepEqual([result.findings[0]?.verdict, result.findings[0]?.confidence], ["PRODUCT_BUG", 1]);
  assert.deepEqual(finished?.usage, { inputTokens: 100, outputTokens: 20 });

  const prompt = JSON.stringify(requests[0]?.messages);
  assert.ok(prompt.includes("assert -1 >= 0") && prompt.includes("1 failed, 1 passed"));
  assert.ok(!prompt.includes("hunter2") && !prompt.includes("abc.def.ghi"), "secrets must be redacted");
  assert.ok(requests[0]?.system.includes('"findings"') && requests[0].tools?.some((tool) => tool.name === "get_execution_logs"), "the schema and the tools are given");
  assert.deepEqual(finished?.skills?.map((skill) => skill.id), ["root-cause", "pytest"]);
  assert.ok(requests[0]?.system.includes('Lines that begin with "E" are the error') && !requests[0].system.includes("cy.visit"), "only the skills of its tool");

  assert.equal((await service.latest(INITIAL_WORKSPACE, "execution", ["exec-1"]))[0]?.id, started.id);
});

test("requests that cannot be analyzed fail fast and nothing is stored", async () => {
  current = await useTempDatabase();
  const service = new AiService(() => readyConfig, () => fakeProvider([]));
  await assert.rejects(() => service.startBriefing(INITIAL_WORKSPACE, "nope", 7, 0), /Project not found/);

  await saveExecutionJob({ ...failedJob(), id: "ok", status: "PASSED" });
  await assert.rejects(() => service.startExecutionTriage(INITIAL_WORKSPACE, "ok"), AiRequestError);
  await assert.rejects(() => service.startExecutionTriage(INITIAL_WORKSPACE, "missing"), /not found/);

  const notConfigured = new AiService(() => ({ ...readyConfig, ready: false, detail: "Set QUALNEXA_AI_MODEL" }), () => { throw new AiNotConfiguredError("Set QUALNEXA_AI_MODEL"); });
  await saveExecutionJob(failedJob());
  await assert.rejects(() => notConfigured.startExecutionTriage(INITIAL_WORKSPACE, "exec-1"), AiNotConfiguredError);
  assert.deepEqual(await notConfigured.latest(INITIAL_WORKSPACE, "execution", ["exec-1"]), []);
});

test("the quality summary and the unstable tests are of one project", async () => {
  current = await useTempDatabase();
  const manifest = (id: string, name: string): ProjectManifest => ({
    id, name, source: { type: "LOCAL_PATH", location: `/projects/${id}` }, runtimes: [], buildTools: [], frameworks: [],
    testCatalog: { containers: [], labels: [], selectors: [], testCount: 0 }, environments: [], executionProfiles: [], inspectionStatus: "INSPECTED",
  });
  await saveProject(INITIAL_WORKSPACE, manifest("proj", "pytest-demo"));
  await saveProject(INITIAL_WORKSPACE, manifest("other", "other-demo"));
  await saveExecutionJob(failedJob());
  await saveExecutionJob({ ...failedJob(), id: "exec-2", projectId: "other", projectName: "other-demo", status: "PASSED", result: { total: 7, passed: 7, failed: 0, skipped: 0, flaky: 0, source: "junit-xml", tests: [], failures: [] } });

  const requests: AiCompletionRequest[] = [];
  const answer = JSON.stringify({ headline: "One test fails.", summary: "It is a bug.", highlights: [], risks: [], recommendations: [] });
  const service = new AiService(() => readyConfig, () => fakeProvider([{ content: [{ type: "text", text: answer }] }], requests));
  const started = await service.startBriefing(INITIAL_WORKSPACE, "proj", 7, 0);
  assert.equal(started.subject, "project:proj:days:7");
  const done = await until(() => service.getAnalysis(INITIAL_WORKSPACE, started.id), (record) => record.status !== "RUNNING");
  assert.equal(done.status, "COMPLETED", done.error);
  assert.deepEqual((done.result as { facts: unknown }).facts, { runs: 1, passRate: 0, previousPassRate: null, tests: 2, testPassRate: 0.5 });
  assert.ok(!JSON.stringify(requests[0]?.messages ?? "").includes("other-demo"), "nothing of other projects is sent");
  assert.deepEqual(await service.latest(INITIAL_WORKSPACE, "briefing", ["project:other:days:7"]), []);
  await assert.rejects(() => service.startFlakyAnalysis(INITIAL_WORKSPACE, "proj", 7, 0), /No unstable tests of pytest-demo/);
});

test("the assistant answers with tools, keeps the trace and continues the conversation", async () => {
  current = await useTempDatabase();
  await saveExecutionJob(failedJob());

  const requests: AiCompletionRequest[] = [];
  const provider = fakeProvider([
    { stopReason: "tool_use", content: [{ type: "tool_call", id: "c1", name: "list_executions", input: { statuses: ["FAILED"], limit: 5 } }] },
    { content: [{ type: "text", text: "pytest-demo failed in exec-1 (test_negative)." }] },
    { content: [{ type: "text", text: "It is a product bug." }] },
  ], requests);
  const service = new AiService(() => readyConfig, () => provider);

  const conversation = await service.ask(INITIAL_WORKSPACE, "¿Qué falló?");
  const first = await until(() => getConversation(INITIAL_WORKSPACE, conversation.id), (value) => value?.status === "IDLE");
  const [turn] = first?.turns ?? [];
  assert.equal(turn?.status, "COMPLETED", turn?.error);
  assert.equal(turn?.answer, "pytest-demo failed in exec-1 (test_negative).");
  assert.deepEqual(turn?.steps.map((step) => [step.tool, step.ok]), [["list_executions", true]]);
  assert.match(turn?.steps[0]?.summary ?? "", /exec-1/);

  await service.ask(INITIAL_WORKSPACE, "¿Y por qué?", { conversationId: conversation.id });
  const second = await until(() => getConversation(INITIAL_WORKSPACE, conversation.id), (value) => value?.status === "IDLE" && value.turns.length === 2);
  assert.equal(second?.turns[1]?.answer, "It is a product bug.");
  // The second turn carries the whole first exchange (question, tool call, result, answer).
  assert.equal(requests[2]?.messages.length, 5);
});

test("two questions sent at once to a conversation start a single turn", async () => {
  current = await useTempDatabase();
  const provider = fakeProvider([{ content: [{ type: "text", text: "Hi." }] }, { content: [{ type: "text", text: "Yes." }] }]);
  const answer = provider.complete.bind(provider);
  // The answer waits until both questions have been handled: otherwise the second could arrive after it.
  let handled: Promise<unknown> = Promise.resolve();
  provider.complete = async (request) => { await handled; return answer(request); };
  const service = new AiService(() => readyConfig, () => provider);
  const { id } = await service.ask(INITIAL_WORKSPACE, "Hello");
  await until(() => getConversation(INITIAL_WORKSPACE, id), (value) => value?.status === "IDLE");

  let release = () => {};
  handled = new Promise<void>((resolve) => { release = resolve; });
  const both = await Promise.allSettled([service.ask(INITIAL_WORKSPACE, "One?", { conversationId: id }), service.ask(INITIAL_WORKSPACE, "Two?", { conversationId: id })]);
  release();
  assert.deepEqual(both.map((item) => item.status).sort(), ["fulfilled", "rejected"]);
  const after = await until(() => getConversation(INITIAL_WORKSPACE, id), (value) => value?.status === "IDLE");
  assert.equal(after?.turns.length, 2);
});

test("asking twice at once for the same analysis pays for one", async () => {
  current = await useTempDatabase();
  await saveExecutionJob(failedJob());
  const requests: AiCompletionRequest[] = [];
  const service = new AiService(() => readyConfig, () => fakeProvider([{ content: [{ type: "text", text: triageAnswer }] }], requests));

  const [a, b] = await Promise.all([service.startExecutionTriage(INITIAL_WORKSPACE, "exec-1"), service.startExecutionTriage(INITIAL_WORKSPACE, "exec-1")]);
  assert.equal(a.id, b.id);
  await until(() => getAnalysis(INITIAL_WORKSPACE, a.id), (record) => record?.status !== "RUNNING");
  assert.equal(requests.length, 1);
});

test("work left running by a previous backend is marked FAILED at startup", async () => {
  current = await useTempDatabase();
  await saveAnalysis(INITIAL_WORKSPACE, { id: "a1", kind: "execution", subject: "x", status: "RUNNING", createdAt: new Date().toISOString(), provider: "ollama", model: "m" });
  assert.equal(await recoverInterruptedAiWork(), 1);
  assert.deepEqual([(await getAnalysis(INITIAL_WORKSPACE, "a1"))?.status, (await getAnalysis(INITIAL_WORKSPACE, "a1"))?.error], ["FAILED", INTERRUPTED_AI_MESSAGE]);
});

test("the answer is seen while it is written and can be stopped, keeping what was written", async () => {
  current = await useTempDatabase();
  const provider = fakeProvider([]);
  provider.complete = (request) => new Promise((_resolve, reject) => {
    request.onText?.("Half ");
    request.onText?.("an answer");
    request.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
  const service = new AiService(() => readyConfig, () => provider);
  const { id } = await service.ask(INITIAL_WORKSPACE, "Tell me everything", { owner: "ana" });
  const live = await until(() => service.getConversation(INITIAL_WORKSPACE, id, "ana"), (value) => value?.turns[0]?.answer === "Half an answer");
  assert.equal(live?.status, "RUNNING");

  await assert.rejects(service.stop(INITIAL_WORKSPACE, id, "bob"), /not found/i);
  await service.stop(INITIAL_WORKSPACE, id, "ana");
  const stopped = await until(() => getConversation(INITIAL_WORKSPACE, id), (value) => value?.status === "IDLE");
  assert.deepEqual([stopped?.turns[0]?.status, stopped?.turns[0]?.answer, stopped?.messages.length], ["STOPPED", "Half an answer", 2]);

  assert.equal((await service.listConversations(INITIAL_WORKSPACE, "ana")).length, 1);
  assert.equal((await service.listConversations(INITIAL_WORKSPACE, "bob")).length, 0);
  await assert.rejects(service.getConversation(INITIAL_WORKSPACE, id, "bob"), /not found/i);
  await service.deleteConversation(INITIAL_WORKSPACE, id, "ana");
  assert.equal((await service.listConversations(INITIAL_WORKSPACE, "ana")).length, 0);
});

test("a question about an execution carries which one it is", async () => {
  current = await useTempDatabase();
  await saveExecutionJob(failedJob());
  const requests: AiCompletionRequest[] = [];
  const service = new AiService(() => readyConfig, () => fakeProvider([{ content: [{ type: "text", text: "A timeout." }] }], requests));
  const { id } = await service.ask(INITIAL_WORKSPACE, "Why did it fail?", { executionId: "exec-1" });
  const done = await until(() => getConversation(INITIAL_WORKSPACE, id), (value) => value?.status === "IDLE");
  assert.equal(done?.turns[0]?.question, "Why did it fail?");
  assert.equal(done?.turns[0]?.about?.executionId, "exec-1");
  assert.match(JSON.stringify(requests[0]?.messages[0]), /About execution exec-1/);
  // The model starts with the data, without asking for them first.
  assert.match(requests[0]?.system ?? "", /Quality of the last 7 days[\s\S]*Latest executions[\s\S]*The execution of the question[\s\S]*exec-1/);
  assert.equal(requests[0]?.quick, true);
  await assert.rejects(service.ask(INITIAL_WORKSPACE, "And this?", { executionId: "nope" }), /not found/i);
});

test("each AI with a key and a model can be chosen, the main one first", async () => {
  const env = { ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g", OPENAI_API_KEY: "o", QUALNEXA_AI_MODELS: "gemini=gemini-x" };
  assert.deepEqual(aiChoices(env).map((choice) => [choice.provider, choice.main]), [["anthropic", true], ["gemini", false]]);
  assert.equal(readProviderConfig(env, "gemini").model, "gemini-x");
  assert.equal(readProviderConfig(env, "gemini").apiKey, "g");
});

const call = (name: string, input: unknown): Partial<AiCompletion> => ({ stopReason: "tool_use", content: [{ type: "tool_call", id: `${name}-1`, name, input }] });
const answer = (text: string): Partial<AiCompletion> => ({ content: [{ type: "text", text }] });

test("the analyst looks up what is missing, opens a skill and tells both", async () => {
  current = await useTempDatabase();
  await saveExecutionJob({ ...failedJob(), id: "good", status: "PASSED", startedAt: "2026-01-01T10:00:00.000Z", result: { ...failedJob().result!, failed: 0, passed: 2, failures: [], tests: failedJob().result!.tests.map((item) => ({ ...item, status: "PASSED" as const })) } });
  await saveExecutionJob({ ...failedJob(), startedAt: new Date(Date.now() + 60_000).toISOString() });
  const requests: AiCompletionRequest[] = [];
  const service = new AiService(() => readyConfig, () => fakeProvider([call("open_skill", { id: "unstable-test" }), call("get_execution", { executionId: "exec-1" }), answer(triageAnswer)], requests));

  const { id } = await service.startExecutionTriage(INITIAL_WORKSPACE, "exec-1");
  const finished = await until(() => getAnalysis(INITIAL_WORKSPACE, id), (record) => record?.status !== "RUNNING");
  assert.equal(finished?.status, "COMPLETED", finished?.error);
  assert.deepEqual(finished?.steps?.map((step) => [step.tool, step.ok]), [["open_skill", true], ["get_execution", true]]);
  assert.deepEqual(finished?.skills?.map((skill) => skill.id), ["root-cause", "last-good-run", "pytest", "unstable-test"]);
  const compared = JSON.stringify(requests[0]?.messages);
  assert.ok(compared.includes("passedThenAndFailNow") && compared.includes("test_negative"));
  assert.equal(finished?.usage?.inputTokens, 300);
});

test("an analyst that does not finish concludes with what it found", async () => {
  current = await useTempDatabase();
  await saveExecutionJob(failedJob());
  const requests: AiCompletionRequest[] = [];
  const looks = Array.from({ length: 3 }, () => call("get_execution", { executionId: "exec-1" }));
  const service = new AiService(() => readyConfig, () => fakeProvider([...looks, answer(triageAnswer)], requests));
  const { id } = await service.startExecutionTriage(INITIAL_WORKSPACE, "exec-1");
  const finished = await until(() => getAnalysis(INITIAL_WORKSPACE, id), (record) => record?.status !== "RUNNING");
  assert.equal(finished?.status, "COMPLETED", finished?.error);
  assert.ok(requests[3]?.responseSchema && JSON.stringify(requests[3].messages).includes("Also looked up"));
  assert.equal(finished?.usage?.inputTokens, 400);
});

test("failed runs are analyzed by themselves, once, up to the limit and with the rules of the team", async () => {
  current = await useTempDatabase();
  const { updateSettings } = await import("../settings/settings-store.js");
  await updateSettings(OWNER, { QUALNEXA_AI_DAILY_ANALYSES: "1", QUALNEXA_AI_TEAM_RULES: "Look at the .env first" }, "a@b.c", {});
  const requests: AiCompletionRequest[] = [];
  const service = new AiService(() => readyConfig, () => fakeProvider([answer(triageAnswer)], requests));
  const second = { ...failedJob(), id: "exec-2" };
  await saveExecutionJob(failedJob());
  await saveExecutionJob(second);

  await service.analyzeFinished({ ...failedJob(), status: "PASSED" });
  assert.equal(requests.length, 0);
  await Promise.all([service.analyzeFinished(failedJob()), service.analyzeFinished(failedJob()), service.analyzeFinished(second)]);
  assert.equal(requests.length, 1);
  assert.ok(requests[0]?.system.includes("Look at the .env first"));
  const [first] = await service.latest(INITIAL_WORKSPACE, "execution", ["exec-1"]);
  assert.deepEqual([first?.status, first?.automatic], ["COMPLETED", true]);
  assert.deepEqual(await service.latest(INITIAL_WORKSPACE, "execution", ["exec-2"]), []);
  assert.equal((await service.analyst(INITIAL_WORKSPACE)).usedToday, 1);

  await updateSettings(OWNER, { QUALNEXA_AI_DAILY_ANALYSES: "9", QUALNEXA_AI_AUTO_ANALYSIS: false }, "a@b.c", {});
  await service.analyzeFinished(second);
  assert.deepEqual(await service.latest(INITIAL_WORKSPACE, "execution", ["exec-2"]), []);
});

test("each tool brings its skill", async () => {
  const { skillsFor } = await import("./agents/analyst-agent.js");
  const of = (name: string) => skillsFor([name]).map((skill) => skill.id);
  assert.deepEqual(of("Cypress"), ["cypress"]);
  assert.deepEqual(of("Playwright"), ["playwright"]);
  assert.deepEqual(of("Karate"), ["karate"]);
  assert.deepEqual(of("Pytest"), ["pytest"]);
  assert.deepEqual(of("REST Assured (JUnit 5)"), ["rest-assured"]);
  assert.deepEqual(of("Selenium (Cucumber)"), ["selenium", "serenity"]);
  assert.ok(of("Serenity BDD").includes("serenity"));
  assert.ok(of("Appium (WebdriverIO)").includes("appium"));
  assert.deepEqual(of("Commands"), []);
});

test("the summary is seen while it is written", async () => {
  const { draftSummary } = await import("./agents/analysis-agents.js");
  assert.equal(draftSummary('{"summ'), undefined);
  assert.equal(draftSummary('```json\n{ "summary": "Falta \\"X\\" en'), 'Falta "X" en');
  assert.equal(draftSummary('{"summary":"a\\'), "a");
  assert.equal(draftSummary('{"summary":"done","risk":"LOW"'), "done");
});
