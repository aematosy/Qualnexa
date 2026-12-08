import {
  randomUUID,
} from "node:crypto";

import {
  runAgent,
} from "./agent-loop.js";

import {
  publicStatus,
  readAiConfig,
  type AiConfig,
  type AiStatus,
} from "./config.js";

import {
  AiNotConfiguredError,
  AiResponseError,
  textOf,
  type AiProvider,
} from "./model.js";

import {
  getAnalysis,
  getConversation,
  latestAnalyses,
  listConversations,
  saveAnalysis,
  saveConversation,
  type AiAnalysisKind,
  type AiAnalysisRecord,
  type AiConversation,
  type AiTurn,
} from "./ai-store.js";

import {
  analyzeFlakyTests,
  triageExecution,
  writeBriefing,
  type FlakyInput,
} from "./agents/analysis-agents.js";

import {
  ASSISTANT_SYSTEM,
  ASSISTANT_TOOLS,
} from "./agents/assistant-agent.js";

import {
  catalogTestSource,
  executionContext,
  requireExecution,
  testHistory,
} from "./agents/quality-data.js";

import {
  buildDashboard,
  periodBounds,
  type DashboardPeriod,
} from "../analytics/dashboard-analytics.js";

import {
  buildReports,
} from "../analytics/reports-analytics.js";

import {
  listActiveExecutionJobs,
  listExecutionsCreatedSince,
  listLatestExecutionPerProject,
} from "../execution/execution-store.js";

import {
  listProjects,
} from "../project/project-store.js";

import {
  describeAnthropicError,
} from "../../adapters/ai/anthropic-provider.js";

import {
  createAiProvider,
} from "../../adapters/ai/provider-factory.js";

import {
  effectiveEnv,
} from "../settings/settings-store.js";

export class AiRequestError extends Error {}
export class AiNotFoundError extends Error {}

const TRIAGE_STATUSES = new Set(["FAILED", "ERROR", "TIMEOUT"]);
const MAX_FLAKY_TESTS = 8;

function describeError(error: unknown): string {
  return describeAnthropicError(error)
    ?? (error instanceof Error ? error.message : "The AI analysis failed.");
}

/**
 * Runs AI analyses and assistant turns in the background and stores them.
 * Callers get a RUNNING record at once and poll for the result.
 */
export class AiService {
  private readonly running = new Set<string>();

  constructor(
    private readonly readConfig: () => AiConfig = () => readAiConfig(effectiveEnv()),
    private readonly makeProvider: (config: AiConfig) => AiProvider = createAiProvider,
  ) {}

  status(): AiStatus {
    return publicStatus(this.readConfig());
  }

  /** One minimal real call to the configured provider (Settings → Test connection). */
  async testConnection(): Promise<{ provider: string; model: string; latencyMs: number; reply: string }> {
    const provider = this.provider();
    const started = Date.now();
    const completion = await provider.complete({
      system: "You are a connectivity check. Reply with the single word OK.",
      messages: [{ role: "user", content: [{ type: "text", text: "Reply with OK." }] }],
      maxTokens: 512,
    });
    return {
      provider: provider.id,
      model: completion.model,
      latencyMs: Date.now() - started,
      reply: textOf(completion.content).replace(/<think>[\s\S]*?<\/think>/g, "").trim().slice(0, 120),
    };
  }

  private provider(): AiProvider {
    return this.makeProvider(this.readConfig());
  }

  getAnalysis(id: string): AiAnalysisRecord {
    const analysis = getAnalysis(id);
    if (!analysis) throw new AiNotFoundError("Analysis not found.");
    return analysis;
  }

  latest(kind: AiAnalysisKind, subjects: string[]): AiAnalysisRecord[] {
    return latestAnalyses(kind, subjects);
  }

  /** Starts (or joins) the analysis of one subject; `work` produces the result. */
  private start(
    kind: AiAnalysisKind,
    subject: string,
    scope: AiAnalysisRecord["scope"],
    work: (provider: AiProvider) => Promise<{ result: unknown; usage: AiAnalysisRecord["usage"]; model: string }>,
  ): AiAnalysisRecord {
    const key = `${kind}:${subject}`;

    if (this.running.has(key)) {
      const [current] = latestAnalyses(kind, [subject]);
      if (current?.status === "RUNNING") return current;
    }

    const provider = this.provider();
    const record: AiAnalysisRecord = {
      id: randomUUID(), kind, subject, status: "RUNNING", createdAt: new Date().toISOString(),
      provider: provider.id, model: provider.model, scope,
    };

    saveAnalysis(record);
    this.running.add(key);

    void (async () => {
      try {
        const { result, usage, model } = await work(provider);
        saveAnalysis({ ...record, status: "COMPLETED", finishedAt: new Date().toISOString(), result, usage, model });
      } catch (error) {
        saveAnalysis({ ...record, status: "FAILED", finishedAt: new Date().toISOString(), error: describeError(error) });
      } finally {
        this.running.delete(key);
      }
    })();

    return record;
  }

  startExecutionTriage(executionId: string): AiAnalysisRecord {
    const job = (() => {
      try {
        return requireExecution(executionId);
      } catch {
        throw new AiNotFoundError("Execution not found.");
      }
    })();

    if (!TRIAGE_STATUSES.has(job.status)) {
      throw new AiRequestError(`Only FAILED, ERROR or TIMEOUT executions can be triaged (this one is ${job.status}).`);
    }

    return this.start("execution", job.id, { failures: job.result?.failures.length ?? 0 }, async (provider) => {
      const context = await executionContext(job);
      return triageExecution(provider, context);
    });
  }

  private period(days: DashboardPeriod, tzOffsetMinutes: number) {
    const options = { days, tzOffsetMinutes, now: Date.now() };
    const bounds = periodBounds(options);
    const dashboard = buildDashboard({
      executions: listExecutionsCreatedSince(new Date(bounds.previousStart).toISOString()),
      latestPerProject: listLatestExecutionPerProject(),
      active: listActiveExecutionJobs(),
      projects: listProjects(),
    }, options);
    const reports = buildReports(listExecutionsCreatedSince(new Date(bounds.start).toISOString()), [], {}, options);
    return { dashboard, reports };
  }

  startFlakyAnalysis(days: DashboardPeriod, tzOffsetMinutes: number): AiAnalysisRecord {
    const { dashboard } = this.period(days, tzOffsetMinutes);
    const unstable = dashboard.flakyTests.slice(0, MAX_FLAKY_TESTS);

    if (unstable.length === 0) {
      throw new AiRequestError(`No unstable tests in the last ${days} days: nothing to analyze.`);
    }

    return this.start("flaky", `days:${days}`, { tests: unstable.length, days }, async (provider) => {
      const inputs: FlakyInput[] = await Promise.all(unstable.map(async (test) => {
        const history = testHistory(test.projectId, { catalogTestId: test.catalogTestId, suite: test.suite, name: test.name }, 15);
        const source = test.catalogTestId ? await catalogTestSource(test.projectId, test.catalogTestId).catch(() => undefined) : undefined;
        return {
          test: test.name,
          project: test.projectName,
          catalogTestId: test.catalogTestId,
          passes: test.passes,
          failures: test.failures,
          flakyMarks: test.flakyMarks,
          history,
          failureMessages: [...new Set(history.flatMap((entry) => (entry.message ? [entry.message] : [])))].slice(0, 3),
          source: source?.split("\n").slice(0, 60).join("\n"),
        };
      }));

      return analyzeFlakyTests(provider, inputs, days);
    });
  }

  startBriefing(days: DashboardPeriod, tzOffsetMinutes: number): AiAnalysisRecord {
    const { dashboard, reports } = this.period(days, tzOffsetMinutes);

    if (dashboard.kpis.executions === 0) {
      throw new AiRequestError(`No executions in the last ${days} days: nothing to summarize.`);
    }

    return this.start("briefing", `days:${days}`, { executions: dashboard.kpis.executions, days }, (provider) => writeBriefing(provider, dashboard, reports));
  }

  // --- Assistant -------------------------------------------------------------------------

  listConversations() {
    return listConversations();
  }

  getConversation(id: string): AiConversation {
    const conversation = getConversation(id);
    if (!conversation) throw new AiNotFoundError("Conversation not found.");
    return conversation;
  }

  ask(message: string, conversationId?: string): AiConversation {
    const question = message.trim();

    if (!question) {
      throw new AiRequestError("The question is empty.");
    }

    const provider = this.provider();
    const now = new Date().toISOString();
    const existing = conversationId ? this.getConversation(conversationId) : undefined;

    if (existing?.status === "RUNNING") {
      throw new AiRequestError("The assistant is still answering the previous question.");
    }

    const turn: AiTurn = { id: randomUUID(), question, status: "RUNNING", steps: [], startedAt: now };
    const conversation: AiConversation = existing
      ? { ...existing, status: "RUNNING", updatedAt: now, provider: provider.id, turns: [...existing.turns, turn] }
      : { id: randomUUID(), title: question.slice(0, 80), status: "RUNNING", createdAt: now, updatedAt: now, provider: provider.id, turns: [turn], messages: [] };

    saveConversation(conversation);
    void this.runTurn(provider, conversation, turn);
    return conversation;
  }

  private async runTurn(provider: AiProvider, conversation: AiConversation, turn: AiTurn): Promise<void> {
    const update = (changes: Partial<AiTurn>, conversationChanges: Partial<AiConversation> = {}) => {
      Object.assign(turn, changes);
      saveConversation({
        ...conversation,
        ...conversationChanges,
        updatedAt: new Date().toISOString(),
        turns: conversation.turns.map((item) => (item.id === turn.id ? { ...turn } : item)),
      });
    };

    try {
      const result = await runAgent(provider, {
        system: ASSISTANT_SYSTEM,
        messages: [...conversation.messages, { role: "user", content: [{ type: "text", text: turn.question }] }],
        tools: ASSISTANT_TOOLS,
        // Live trace while the agent works.
        onStep: (step) => update({ steps: [...turn.steps, step] }),
      });

      if (!result.answer) {
        throw new AiResponseError("The assistant returned an empty answer.");
      }

      conversation.messages = result.messages;
      update(
        { status: "COMPLETED", answer: result.answer, steps: result.steps, finishedAt: new Date().toISOString(), model: result.model, usage: result.usage },
        { status: "IDLE", messages: result.messages },
      );
    } catch (error) {
      update({ status: "FAILED", error: describeError(error), finishedAt: new Date().toISOString() }, { status: "IDLE" });
    }
  }
}

export {
  AiNotConfiguredError,
};
