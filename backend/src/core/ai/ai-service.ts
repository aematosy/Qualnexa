import {
  getExecutionJob,
} from "../execution/execution-store.js";

import {
  transaction,
  whenAvailable,
} from "../../infrastructure/persistence/database.js";

import {
  randomUUID,
} from "node:crypto";

import {
  providerEntry,
} from "./provider-catalog.js";

import type {
  WorkspaceId,
} from "../workspaces/workspace.js";

import {
  workspaceOfProject,
} from "../project/project-store.js";

import {
  runAgent,
  type AgentStep,
} from "./agent-loop.js";

import {
  aiChoices,
  modelsByProvider,
  publicStatus,
  readAiConfig,
  readProviderConfig,
  type AiChoice,
  type AiConfig,
  type AiStatus,
} from "./config.js";

import {
  AiNotConfiguredError,
  AiResponseError,
  type AiCompletion,
  textOf,
  type AiMessage,
  type AiProvider,
} from "./model.js";

import {
  countAutomaticAnalyses,
  deleteConversation,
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
  guidanceText,
  triageExecution,
  writeBriefing,
  type FlakyInput,
} from "./agents/analysis-agents.js";

import {
  ASSISTANT_SYSTEM,
} from "./agents/assistant-agent.js";

import {
  CHAT_TOOLS,
  chatSnapshot,
  compareWithLastPassed,
  INVESTIGATION_TOOLS,
  SKILLS,
  skillsFor,
  skillTool,
} from "./agents/analyst-agent.js";

import {
  refOf,
  type AnalystSkill,
  type SkillRef,
} from "./skills/skill.js";

import {
  LAST_GOOD_RUN,
  QUALITY_SUMMARY,
  ROOT_CAUSE,
  RUN_WITHOUT_TESTS,
  UNSTABLE_TEST,
} from "./skills/task-skills.js";

import type {
  ExecutionJob,
} from "../execution/model.js";

import {
  catalogTestSource,
  executionContext,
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
  getProject,
} from "../project/project-store.js";

import {
  describeAnthropicError,
} from "../../adapters/ai/anthropic-provider.js";

import {
  createAiProvider,
} from "../../adapters/ai/provider-factory.js";

import {
  effectiveEnv,
  updateSettings,
} from "../settings/settings-store.js";

export class AiRequestError extends Error {}
export class AiNotFoundError extends Error {}

const TRIAGE_STATUSES = new Set(["FAILED", "ERROR", "TIMEOUT"]);
const MAX_FLAKY_TESTS = 8;

const DEFAULT_DAILY_ANALYSES = 20;
const DAY_MS = 86_400_000;
/** Before the proxy of the published version gives up on the request. */
const TEST_TIMEOUT_MS = 40_000;
const DRAFT_EVERY_MS = 1_000;

const periodSubject = (projectId: string, days: number) => `project:${projectId}:days:${days}`;

interface Work {
  skills: AnalystSkill[];
  automatic?: boolean;
  run: (provider: AiProvider, progress: (changes: Partial<AiAnalysisRecord>) => Promise<void>) => Promise<{ result: unknown; usage: AiAnalysisRecord["usage"]; model: string }>;
}

/** The database did not accept the end of a background task; the next start closes it as interrupted. */
function reportLostWork(error: unknown): void {
  console.error("AI result not saved:", error instanceof Error ? error.message : error);
}

function describeError(error: unknown): string {
  return describeAnthropicError(error)
    ?? (error instanceof Error ? error.message : "The AI analysis failed.");
}

/**
 * Runs AI analyses and assistant turns in the background and stores them.
 * Callers get a RUNNING record at once and poll for the result.
 */
export class AiService {
  /** Analyses in progress by kind and subject, from the moment they are asked for. */
  private readonly running = new Map<string, Promise<AiAnalysisRecord>>();

  constructor(
    private readonly readConfig: (workspace: WorkspaceId) => AiConfig | Promise<AiConfig> = async (workspace) => readAiConfig(await effectiveEnv(workspace)),
    private readonly makeProvider: (config: AiConfig) => AiProvider = createAiProvider,
  ) {}

  async status(workspace: WorkspaceId): Promise<AiStatus> {
    return publicStatus(await this.readConfig(workspace));
  }

  /** One minimal real call to the configured provider (Settings → Test connection). */
  async testConnection(workspace: WorkspaceId, id?: string): Promise<{ provider: string; model: string; latencyMs: number; reply: string }> {
    const provider = id ? this.makeProvider(readProviderConfig(await effectiveEnv(workspace), id)) : await this.provider(workspace);
    const started = Date.now();
    const signal = AbortSignal.timeout(TEST_TIMEOUT_MS);
    const slow = () => new AiResponseError(`${provider.model} did not answer in ${TEST_TIMEOUT_MS / 1000} seconds. It may be busy: try again or choose another model.`);
    let completion: AiCompletion;
    try {
      completion = await provider.complete({
        system: "You are a connectivity check. Reply with the single word OK.",
        messages: [{ role: "user", content: [{ type: "text", text: "Reply with OK." }] }],
        maxTokens: 512,
        signal,
      });
    } catch (error) {
      throw signal.aborted ? slow() : error;
    }
    if (signal.aborted) throw slow();
    return {
      provider: provider.id,
      model: completion.model,
      latencyMs: Date.now() - started,
      reply: textOf(completion.content).replace(/<think>[\s\S]*?<\/think>/g, "").trim().slice(0, 120),
    };
  }

  private async provider(workspace: WorkspaceId): Promise<AiProvider> {
    return this.makeProvider(await this.readConfig(workspace));
  }

  async getAnalysis(workspace: WorkspaceId, id: string): Promise<AiAnalysisRecord> {
    const analysis = await getAnalysis(workspace, id);
    if (!analysis) throw new AiNotFoundError("Analysis not found.");
    return analysis;
  }

  latest(workspace: WorkspaceId, kind: AiAnalysisKind, subjects: string[]): Promise<AiAnalysisRecord[]> {
    return latestAnalyses(workspace, kind, subjects);
  }

  /** Starts (or joins) the analysis of one subject; `work` produces the result. */
  private async start(
    workspace: WorkspaceId,
    kind: AiAnalysisKind,
    subject: string,
    scope: AiAnalysisRecord["scope"],
    work: Work,
  ): Promise<AiAnalysisRecord> {
    const key = `${kind}:${subject}`;

    const current = this.running.get(key);
    if (current) return current;

    const starting = this.begin(workspace, kind, subject, scope, work, () => this.running.delete(key));
    this.running.set(key, starting);

    try {
      return await starting;
    } catch (error) {
      this.running.delete(key);
      throw error;
    }
  }

  private async begin(
    workspace: WorkspaceId,
    kind: AiAnalysisKind,
    subject: string,
    scope: AiAnalysisRecord["scope"],
    work: Work,
    done: () => void,
  ): Promise<AiAnalysisRecord> {
    const provider = await this.provider(workspace);
    let record: AiAnalysisRecord = {
      id: randomUUID(), kind, subject, status: "RUNNING", createdAt: new Date().toISOString(),
      provider: provider.id, model: provider.model, scope, skills: work.skills.map(refOf),
      ...(work.automatic ? { automatic: true } : {}),
    };
    const started = record;

    await saveAnalysis(workspace, record);

    // What it does is seen while it works. Losing one of these notes does not stop it.
    // One after another, so that none arrives after the final result.
    let saving: Promise<unknown> = Promise.resolve();
    const progress = (changes: Partial<AiAnalysisRecord>) => {
      record = { ...record, ...changes };
      const current = record;
      saving = saving.then(() => saveAnalysis(workspace, current)).catch(() => undefined);
      return saving.then(() => undefined);
    };

    this.working.set(record.id, (async () => {
      try {
        const { result, usage, model } = await work.run(provider, progress);
        await saving;
        record = { ...record, draft: undefined };
        await whenAvailable(() => saveAnalysis(workspace, { ...record, status: "COMPLETED", finishedAt: new Date().toISOString(), result, usage, model }));
      } catch (error) {
        await saving;
        record = { ...record, draft: undefined };
        await whenAvailable(() => saveAnalysis(workspace, { ...record, status: "FAILED", finishedAt: new Date().toISOString(), error: describeError(error) }));
      } finally {
        done();
        this.working.delete(started.id);
      }
    })().catch(reportLostWork));

    return started;
  }

  /** The analyses in progress, to wait for them. */
  private readonly working = new Map<string, Promise<void>>();
  /** The last automatic analysis of each space: the failures of one do not delay the ones of another. */
  private readonly automatic = new Map<WorkspaceId, Promise<void>>();

  private async teamRules(workspace: WorkspaceId): Promise<string | undefined> {
    return (await effectiveEnv(workspace)).QUALNEXA_AI_TEAM_RULES?.trim() || undefined;
  }

  /** What the analyst has: its skills and how much it works by itself. */
  async analyst(workspace: WorkspaceId): Promise<{ automatic: boolean; dailyLimit: number; usedToday: number; skills: (SkillRef & { description: string; kind: AnalystSkill["kind"] })[] }> {
    const env = await effectiveEnv(workspace);
    return {
      automatic: env.QUALNEXA_AI_AUTO_ANALYSIS?.trim().toLowerCase() !== "false",
      dailyLimit: Number(env.QUALNEXA_AI_DAILY_ANALYSES) || DEFAULT_DAILY_ANALYSES,
      usedToday: await countAutomaticAnalyses(workspace, new Date(Date.now() - DAY_MS).toISOString()),
      skills: SKILLS.map(({ id, title, description, kind }) => ({ id, title, description, kind })),
    };
  }

  /**
   * A run finished: if it failed, the analyst looks at it. One at a time, so
   * a batch of failures neither floods the provider nor passes the limit.
   */
  async analyzeFinished(job: Pick<ExecutionJob, "id" | "projectId" | "status">): Promise<void> {
    if (!TRIAGE_STATUSES.has(job.status)) return;
    const workspace = await workspaceOfProject(job.projectId);
    const turn = (this.automatic.get(workspace) ?? Promise.resolve()).then(async () => {
      if (!(await this.status(workspace)).ready) return;
      const { automatic, dailyLimit, usedToday } = await this.analyst(workspace);
      if (!automatic || usedToday >= dailyLimit) return;
      // A notification or a person may have asked for it already.
      if ((await latestAnalyses(workspace, "execution", [job.id])).length > 0) return;
      const { id } = await this.startExecutionTriage(workspace, job.id, true);
      await this.working.get(id);
    }).catch((error: unknown) => {
      console.error("Automatic analysis not started:", error instanceof Error ? error.message : error);
    });
    this.automatic.set(workspace, turn);
    return turn;
  }

  async startExecutionTriage(workspace: WorkspaceId, executionId: string, automatic = false): Promise<AiAnalysisRecord> {
    const job = await getExecutionJob(workspace, executionId);
    if (!job) throw new AiNotFoundError("Execution not found.");

    if (!TRIAGE_STATUSES.has(job.status)) {
      throw new AiRequestError(`Only FAILED, ERROR or TIMEOUT executions can be triaged (this one is ${job.status}).`);
    }

    const lastPassed = await compareWithLastPassed(workspace, job);
    const skills = skillsFor(job.frameworks, ROOT_CAUSE, ...(lastPassed ? [LAST_GOOD_RUN] : []), ...(job.result?.failures.length ? [] : [RUN_WITHOUT_TESTS]));

    return this.start(workspace, "execution", job.id, { failures: job.result?.failures.length ?? 0 }, {
      skills,
      automatic,
      run: async (provider, progress) => {
        const used = skills.map(refOf);
        const steps: AgentStep[] = [];
        let drafted = 0;
        return triageExecution(provider, await executionContext(workspace, job), {
          workspace,
          skills,
          teamRules: await this.teamRules(workspace),
          tools: [...INVESTIGATION_TOOLS, skillTool(skills, (skill) => { if (!used.some((item) => item.id === skill.id)) used.push(skill); })],
          lastPassed,
          onStep: (step) => {
            steps.push(step);
            return progress({ steps: [...steps], skills: [...used], draft: undefined });
          },
          onSummary: (draft) => {
            if (Date.now() - drafted < DRAFT_EVERY_MS) return;
            drafted = Date.now();
            void progress({ draft });
          },
        });
      },
    });
  }

  /** The period of one project: mixing projects hides the one that fails. */
  private async period(workspace: WorkspaceId, projectId: string, days: DashboardPeriod, tzOffsetMinutes: number) {
    const project = await getProject(workspace, projectId);
    if (!project) throw new AiNotFoundError("Project not found.");
    const own = <Item extends { job: { projectId: string } }>(items: Item[]) => items.filter((item) => item.job.projectId === projectId);
    const options = { days, tzOffsetMinutes, now: Date.now() };
    const bounds = periodBounds(options);
    const dashboard = buildDashboard({
      executions: own(await listExecutionsCreatedSince(workspace, new Date(bounds.previousStart).toISOString())),
      latestPerProject: own(await listLatestExecutionPerProject(workspace)),
      active: (await listActiveExecutionJobs(workspace)).filter((job) => job.projectId === projectId),
      projects: [project],
    }, options);
    const reports = buildReports(own(await listExecutionsCreatedSince(workspace, new Date(bounds.start).toISOString())), [], { projectId }, options);
    return { project, dashboard, reports };
  }

  async startFlakyAnalysis(workspace: WorkspaceId, projectId: string, days: DashboardPeriod, tzOffsetMinutes: number): Promise<AiAnalysisRecord> {
    const { project, dashboard } = await this.period(workspace, projectId, days, tzOffsetMinutes);
    const unstable = dashboard.flakyTests.slice(0, MAX_FLAKY_TESTS);

    if (unstable.length === 0) {
      throw new AiRequestError(`No unstable tests of ${project.name} in the last ${days} days: nothing to analyze.`);
    }

    const skills = skillsFor(project.frameworks.map((framework) => framework.displayName), UNSTABLE_TEST);

    return this.start(workspace, "flaky", periodSubject(projectId, days), { tests: unstable.length, days }, { skills, run: async (provider) => {
      const inputs: FlakyInput[] = await Promise.all(unstable.map(async (test) => {
        const history = await testHistory(workspace, test.projectId, { catalogTestId: test.catalogTestId, suite: test.suite, name: test.name }, 15);
        const source = test.catalogTestId ? await catalogTestSource(workspace, test.projectId, test.catalogTestId).catch(() => undefined) : undefined;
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

      return analyzeFlakyTests(provider, inputs, days, { skills, teamRules: await this.teamRules(workspace) });
    } });
  }

  async startBriefing(workspace: WorkspaceId, projectId: string, days: DashboardPeriod, tzOffsetMinutes: number): Promise<AiAnalysisRecord> {
    const { project, dashboard, reports } = await this.period(workspace, projectId, days, tzOffsetMinutes);

    if (dashboard.kpis.executions === 0) {
      throw new AiRequestError(`No executions of ${project.name} in the last ${days} days: nothing to summarize.`);
    }

    return this.start(workspace, "briefing", periodSubject(projectId, days), { executions: dashboard.kpis.executions, days }, {
      skills: [QUALITY_SUMMARY],
      run: async (provider) => writeBriefing(provider, dashboard, reports, { skills: [QUALITY_SUMMARY], teamRules: await this.teamRules(workspace) }),
    });
  }

  // --- Assistant -------------------------------------------------------------------------

  /** The AIs that are ready to answer in the chat, the main one first. */
  async choices(workspace: WorkspaceId): Promise<AiChoice[]> {
    return aiChoices(await effectiveEnv(workspace));
  }

  /** Leaves an AI ready for the chat with this model. The first one that works is also the main one. */
  async useModel(workspace: WorkspaceId, provider: string, model: string, by: string): Promise<void> {
    if (!providerEntry(provider)) throw new AiRequestError("Unknown AI provider.");
    if (!model || /[,=\s]/.test(model)) throw new AiRequestError("That model name is not valid.");
    const env = await effectiveEnv(workspace);
    const main = readAiConfig(env);

    if (main.provider === provider || !main.ready) {
      await updateSettings({ workspace, owner: false }, { QUALNEXA_AI_PROVIDER: provider, QUALNEXA_AI_MODEL: model, ...(main.provider === provider ? {} : { QUALNEXA_AI_BASE_URL: null }) }, by);
      return;
    }
    const models = modelsByProvider(env).set(provider, model);
    await updateSettings({ workspace, owner: false }, { QUALNEXA_AI_MODELS: [...models].map((pair) => pair.join("=")).join(",") }, by);
  }

  listConversations(workspace: WorkspaceId, owner?: string) {
    return listConversations(workspace, owner);
  }

  /** `owner` limits it to the conversations of that account. */
  async getConversation(workspace: WorkspaceId, id: string, owner?: string): Promise<AiConversation> {
    const conversation = await getConversation(workspace, id);
    if (!conversation || (owner && conversation.owner && conversation.owner !== owner)) throw new AiNotFoundError("Conversation not found.");
    const live = this.answering.get(id);
    return live?.turn.status === "RUNNING" ? { ...conversation, turns: conversation.turns.map((turn) => (turn.id === live.turn.id ? { ...live.turn, answer: live.draft || undefined } : turn)) } : conversation;
  }

  async deleteConversation(workspace: WorkspaceId, id: string, owner?: string): Promise<void> {
    await this.getConversation(workspace, id, owner);
    if (this.answering.has(id)) throw new AiRequestError("Stop the answer first.");
    await deleteConversation(workspace, id);
  }

  async ask(workspace: WorkspaceId, message: string, options: { conversationId?: string | undefined; provider?: string | undefined; owner?: string | undefined; executionId?: string | undefined } = {}): Promise<AiConversation> {
    const question = message.trim();

    if (!question) {
      throw new AiRequestError("The question is empty.");
    }

    const { conversationId, owner } = options;
    const provider = options.provider ? this.makeProvider(readProviderConfig(await effectiveEnv(workspace), options.provider)) : await this.provider(workspace);
    const job = options.executionId ? await getExecutionJob(workspace, options.executionId) : undefined;
    if (options.executionId && !job) throw new AiNotFoundError("Execution not found.");

    const now = new Date().toISOString();
    const turn: AiTurn = {
      id: randomUUID(), question, status: "RUNNING", steps: [], startedAt: now, model: provider.model,
      ...(job ? { about: { executionId: job.id, label: job.projectName } } : {}),
    };

    // Two questions sent at once must not both start a turn.
    const conversation = await transaction(async () => {
      const existing = conversationId ? await this.getConversation(workspace, conversationId, owner) : undefined;

      if (existing?.status === "RUNNING") {
        throw new AiRequestError("The assistant is still answering the previous question.");
      }

      const next: AiConversation = existing
        ? {
          ...existing, status: "RUNNING", updatedAt: now, provider: provider.id, turns: [...existing.turns, turn],
          // What one AI looked up is written its own way: another one gets only what was said.
          messages: existing.provider === provider.id ? existing.messages : onlyWhatWasSaid(existing.messages),
        }
        : { id: randomUUID(), owner, title: question.slice(0, 80), status: "RUNNING", createdAt: now, updatedAt: now, provider: provider.id, turns: [turn], messages: [] };

      await saveConversation(workspace, next);
      this.answering.set(next.id, { turn, draft: "", stop: new AbortController(), watchers: new Set() });
      return next;
    }, "ai-conversations");

    void this.runTurn(workspace, provider, conversation, turn).catch(reportLostWork);
    return conversation;
  }

  /** Answers being written now: what is seen while they arrive, and how to stop them. */
  private readonly answering = new Map<string, { turn: AiTurn; draft: string; stop: AbortController; watchers: Set<() => void> }>();

  /** Tells `changed` about each change of the answer until it ends. False when nothing is being answered. */
  watch(conversationId: string, changed: () => void): (() => void) | undefined {
    const live = this.answering.get(conversationId);
    if (!live) return undefined;
    live.watchers.add(changed);
    return () => live.watchers.delete(changed);
  }

  live(conversationId: string): { turn: AiTurn; draft: string } | undefined {
    return this.answering.get(conversationId);
  }

  async stop(workspace: WorkspaceId, conversationId: string, owner?: string): Promise<void> {
    await this.getConversation(workspace, conversationId, owner);
    this.answering.get(conversationId)?.stop.abort();
  }

  private async runTurn(workspace: WorkspaceId, provider: AiProvider, conversation: AiConversation, turn: AiTurn): Promise<void> {
    const live = this.answering.get(conversation.id);
    const tell = () => live?.watchers.forEach((changed) => changed());
    const update = async (changes: Partial<AiTurn>, conversationChanges: Partial<AiConversation> = {}) => {
      Object.assign(turn, changes);
      tell();
      const next: AiConversation = {
        ...conversation,
        ...conversationChanges,
        updatedAt: new Date().toISOString(),
        turns: conversation.turns.map((item) => (item.id === turn.id ? { ...turn } : item)),
      };
      await whenAvailable(() => saveConversation(workspace, next));
    };
    const text = turn.about ? `About execution ${turn.about.executionId} (project ${turn.about.label}): ${turn.question}` : turn.question;
    const asked: AiMessage[] = [...conversation.messages, { role: "user", content: [{ type: "text", text }] }];

    try {
      const [snapshot, teamRules] = await Promise.all([chatSnapshot(workspace, turn.about?.executionId), this.teamRules(workspace)]);
      const result = await runAgent(provider, {
        workspace,
        quick: true,
        system: [ASSISTANT_SYSTEM, "Open the skill of the tool or of the kind of question before explaining a failure.", guidanceText({ skills: [], teamRules }), snapshot].filter(Boolean).join("\n\n"),
        messages: asked,
        tools: [...CHAT_TOOLS, skillTool([])],
        signal: live?.stop.signal,
        onDraft: (draft) => {
          if (!live) return;
          live.draft = draft;
          tell();
        },
        // Live trace while the agent works.
        onStep: (step) => {
          if (live) live.draft = "";
          return update({ steps: [...turn.steps, step] });
        },
      });

      if (!result.answer) {
        throw new AiResponseError("The assistant returned an empty answer.");
      }

      await update(
        { status: "COMPLETED", answer: result.answer, steps: result.steps, finishedAt: new Date().toISOString(), model: result.model, usage: result.usage },
        { status: "IDLE", messages: result.messages },
      );
    } catch (error) {
      const finishedAt = new Date().toISOString();
      if (live?.stop.signal.aborted) {
        const answer = live.draft.trim();
        await update(
          { status: "STOPPED", finishedAt, ...(answer ? { answer } : {}) },
          { status: "IDLE", ...(answer ? { messages: [...asked, { role: "assistant", content: [{ type: "text", text: answer }] }] } : {}) },
        );
      } else {
        await update({ status: "FAILED", error: describeError(error), finishedAt }, { status: "IDLE" });
      }
    } finally {
      this.answering.delete(conversation.id);
      tell();
    }
  }
}

function onlyWhatWasSaid(messages: AiMessage[]): AiMessage[] {
  return messages.flatMap((message) => {
    const text = message.content.some((block) => block.type !== "text") ? "" : textOf(message.content);
    return text ? [{ role: message.role, content: [{ type: "text" as const, text }] }] : [];
  });
}

export {
  AiNotConfiguredError,
};
