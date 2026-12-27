import {
  outboundFetch,
} from "../net/outbound-fetch.js";

import {
  whenAvailable,
} from "../../infrastructure/persistence/database.js";

import {
  createHash,
} from "node:crypto";

import type {
  ExecutionJob,
} from "../execution/model.js";

import {
  listProjectExecutionsSince,
} from "../execution/execution-store.js";

import {
  readAccountConfig,
  type AccountConfig,
} from "../accounts/account-config.js";

import {
  sendMail,
} from "../accounts/mailer.js";

import {
  installationEnv,
} from "../settings/settings-store.js";

import type {
  WorkspaceId,
} from "../workspaces/workspace.js";

import {
  workspaceOfProject,
} from "../project/project-store.js";

import {
  detectEvents,
  eventsForRule,
  isFailingExecution,
  type DetectedEvents,
} from "./event-detector.js";

import {
  buildAiMessage,
  buildMessage,
  emailContent,
  slackPayload,
  teamsPayload,
  testMessage,
  type NotificationMessage,
} from "./formatters.js";

import {
  getChannel,
  listChannels,
  listRules,
  recordDelivery,
  wasSentSince,
} from "./notification-store.js";

import type {
  ChannelTarget,
  DeliveryKind,
  DeliveryRecord,
  NotificationEvent,
  NotificationRule,
} from "./model.js";

import {
  NotificationError,
} from "./model.js";

const FAILING: ReadonlySet<ExecutionJob["status"]> = new Set(["FAILED", "ERROR", "TIMEOUT"]);
const DEDUP_WINDOW_MS = 6 * 3_600_000;
const HISTORY_DAYS = 14;
const TIMEOUT_MS = 10_000;

/** What the service needs from AI Insights (kept narrow for tests). */
export interface TriageSource {
  status(workspace: WorkspaceId): Promise<{ ready: boolean }>;
  startExecutionTriage(workspace: WorkspaceId, executionId: string): Promise<{ id: string; status: string }>;
  getAnalysis(workspace: WorkspaceId, id: string): Promise<{ status: string; result?: unknown; error?: string | undefined }>;
}

export interface NotificationServiceOptions {
  fetchImpl?: typeof fetch;
  ai?: TriageSource | undefined;
  config?: () => AccountConfig | Promise<AccountConfig>;
  /** Waits before retry 1, 2 and 3. */
  retryDelaysMs?: number[];
  aiPollMs?: number;
  aiTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

class SendError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly retryAfterMs?: number) {
    super(message);
  }
}

/**
 * Turns finished executions into notifications: detects events, matches
 * rules, formats per channel, suppresses duplicates for 6 hours, retries
 * transient failures and records every delivery. Never throws to callers.
 */
export class NotificationService {
  private readonly fetchImpl: typeof fetch;
  private readonly config: () => AccountConfig | Promise<AccountConfig>;
  private readonly retryDelaysMs: number[];
  private readonly aiPollMs: number;
  private readonly aiTimeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: NotificationServiceOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? outboundFetch;
    this.config = options.config ?? (() => readAccountConfig());
    this.retryDelaysMs = options.retryDelaysMs ?? [2_000, 10_000, 30_000];
    this.aiPollMs = options.aiPollMs ?? 10_000;
    this.aiTimeoutMs = options.aiTimeoutMs ?? 20 * 60_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  static async allowAnyHost(): Promise<boolean> {
    return (await installationEnv()).QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST?.trim().toLowerCase() === "true";
  }

  /** Entry point for finished executions; resolves when every alert (not the AI follow-up) was handled. */
  async handleExecutionFinished(job: ExecutionJob): Promise<DeliveryRecord[]> {
    if (!isFailingExecution(job) && job.status !== "PASSED") return [];

    const workspace = await workspaceOfProject(job.projectId);
    const rules = (await listRules(workspace)).filter((rule) => rule.enabled);
    if (rules.length === 0) return [];

    const history = await listProjectExecutionsSince(workspace, job.projectId, new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString());
    const detected = detectEvents(job, history);
    const channels = new Map((await listChannels(workspace)).map((channel) => [channel.id, channel]));
    const frontendUrl = (await this.config()).frontendUrl;
    const work: Array<Promise<DeliveryRecord>> = [];
    const aiTargets = new Map<string, { rule: NotificationRule; channel: ChannelTarget }>();

    for (const rule of rules) {
      const events = eventsForRule(rule, job, detected);
      for (const event of events) {
        const message = buildMessage(event, job, detected, frontendUrl, rule.passRateThreshold);
        for (const channelId of rule.channelIds) {
          const channel = channels.get(channelId);
          if (!channel?.enabled) continue;
          work.push(this.deliver(workspace, { rule, channel, event, kind: "ALERT", job, message, dedupKey: this.dedupKey(rule, channel, event, job, detected) }));
          if (rule.includeAi && FAILING.has(job.status)) aiTargets.set(`${rule.id}|${channel.id}`, { rule, channel });
        }
      }
    }

    const records = await Promise.all(work);

    if (aiTargets.size > 0) {
      void this.followUpWithAi(workspace, job, [...aiTargets.values()]).catch((error: unknown) => {
        console.error("AI follow-up failed", error instanceof Error ? error.message : error);
      });
    }

    return records;
  }

  /** Sends an example message through one channel. */
  async testChannel(workspace: WorkspaceId, channelId: string): Promise<DeliveryRecord> {
    const channel = await getChannel(workspace, channelId);
    if (!channel) throw new NotificationError(404, "Channel not found.");
    return this.deliver(workspace, { channel, event: "TEST", kind: "TEST", message: testMessage(channel.name, (await this.config()).frontendUrl) });
  }

  private dedupKey(rule: NotificationRule, channel: ChannelTarget, event: NotificationEvent, job: ExecutionJob, detected: DetectedEvents): string {
    const tests = (event === "REGRESSION" ? detected.regression?.tests : event === "NEW_FLAKY" ? detected.newFlaky?.tests : event === "EXECUTION_FAILED" ? detected.failed?.tests : [])
      ?.map((test) => test.testKey).sort() ?? [];
    const signature = event === "EXECUTION_FAILED" && tests.length === 0 ? job.status : tests.join(",");
    return createHash("sha256").update([rule.id, channel.id, event, job.projectId, detected.scope.environment, detected.scope.branch, signature].join("|")).digest("hex");
  }

  private async deliver(workspace: WorkspaceId, input: {
    rule?: NotificationRule;
    channel: ChannelTarget;
    event: NotificationEvent | "TEST";
    kind: DeliveryKind;
    job?: ExecutionJob;
    message: NotificationMessage;
    dedupKey?: string;
  }): Promise<DeliveryRecord> {
    const base = {
      ruleId: input.rule?.id,
      channelId: input.channel.id,
      event: input.event,
      kind: input.kind,
      projectId: input.job?.projectId,
      executionId: input.job?.id,
      summary: input.message.title,
      dedupKey: input.dedupKey,
    };

    if (input.dedupKey && await wasSentSince(input.dedupKey, new Date(Date.now() - DEDUP_WINDOW_MS).toISOString())) {
      return recordDelivery(workspace, { ...base, status: "SUPPRESSED", attempts: 0, error: "Same alert already sent in the last 6 hours." });
    }

    let attempts = 0;

    for (;;) {
      attempts += 1;
      try {
        await this.send(input.channel, input.message);
        break;
      } catch (error) {
        const failure = error instanceof SendError ? error : new SendError(error instanceof Error ? error.message : "Delivery failed.", false);
        const delay = this.retryDelaysMs[attempts - 1];
        if (!failure.retryable || delay === undefined) {
          return whenAvailable(() => recordDelivery(workspace, { ...base, status: "FAILED", attempts, error: failure.message.slice(0, 500) }));
        }
        await this.sleep(failure.retryAfterMs !== undefined ? Math.min(failure.retryAfterMs, 60_000) : delay);
      }
    }

    const sentAt = new Date().toISOString();
    return whenAvailable(() => recordDelivery(workspace, { ...base, status: "SENT", attempts, sentAt }));
  }

  private async send(channel: ChannelTarget, message: NotificationMessage): Promise<void> {
    if (channel.type === "EMAIL") {
      const recipients = channel.recipients ?? [];
      if (recipients.length === 0) throw new SendError("The channel has no recipients.", false);
      const content = emailContent(message);
      for (const to of recipients) {
        try {
          await sendMail({ to, ...content }, await this.config(), this.fetchImpl);
        } catch (error) {
          throw new SendError(error instanceof Error ? error.message : "Email delivery failed.", false);
        }
      }
      return;
    }

    if (!channel.url) throw new SendError("The webhook URL cannot be read: enter it again.", false);

    let response: Response;
    try {
      response = await this.fetchImpl(channel.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(channel.type === "SLACK" ? slackPayload(message) : teamsPayload(message)),
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      // Never include the URL: network errors may echo it.
      throw new SendError(`Network error${error instanceof Error && error.name === "TimeoutError" ? " (timeout)" : ""}.`, true);
    }

    if (response.ok) return;

    const body = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
    const retryAfter = Number(response.headers.get("retry-after"));
    const retryable = response.status === 429 || response.status >= 500;
    throw new SendError(`${channel.type === "SLACK" ? "Slack" : "Teams"} answered ${response.status}${body ? `: ${body}` : ""}`, retryable, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined);
  }

  private async followUpWithAi(workspace: WorkspaceId, job: ExecutionJob, targets: Array<{ rule: NotificationRule; channel: ChannelTarget }>): Promise<void> {
    const skip = async (reason: string) => {
      for (const { rule, channel } of targets) {
        await recordDelivery(workspace, { ruleId: rule.id, channelId: channel.id, event: "EXECUTION_FAILED", kind: "AI_FOLLOW_UP", projectId: job.projectId, executionId: job.id, status: "SKIPPED", attempts: 0, error: reason, summary: `AI analysis · ${job.projectName}` });
      }
    };

    const ai = this.options.ai;
    if (!ai || !(await ai.status(workspace)).ready) {
      await skip("No AI provider is ready.");
      return;
    }

    let analysis: { id: string; status: string };
    try {
      analysis = await ai.startExecutionTriage(workspace, job.id);
    } catch (error) {
      await skip(error instanceof Error ? error.message : "The AI analysis could not start.");
      return;
    }

    const deadline = Date.now() + this.aiTimeoutMs;
    let current = await ai.getAnalysis(workspace, analysis.id);
    while (current.status === "RUNNING" && Date.now() < deadline) {
      await this.sleep(this.aiPollMs);
      current = await ai.getAnalysis(workspace, analysis.id);
    }

    if (current.status !== "COMPLETED" || !current.result) {
      await skip(current.status === "RUNNING" ? "The AI analysis did not finish in time." : `The AI analysis failed${current.error ? `: ${current.error}` : "."}`);
      return;
    }

    const message = buildAiMessage(job, current.result as Parameters<typeof buildAiMessage>[1], (await this.config()).frontendUrl);
    await Promise.all(targets.map(({ rule, channel }) => this.deliver(workspace, { rule, channel, event: "EXECUTION_FAILED", kind: "AI_FOLLOW_UP", job, message })));
  }
}
