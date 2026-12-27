import {
  all,
  one,
  run,
} from "../../infrastructure/persistence/database.js";

import type {
  AgentStep,
} from "./agent-loop.js";

import type {
  SkillRef,
} from "./skills/skill.js";

import type {
  AiMessage,
  AiProviderId,
  AiUsage,
} from "./model.js";

export type AiAnalysisKind = "execution" | "flaky" | "briefing";
export type AiWorkStatus = "RUNNING" | "COMPLETED" | "FAILED";

export interface AiAnalysisRecord {
  id: string;
  kind: AiAnalysisKind;
  /** Execution id for triage; `days:<n>` for flaky and briefing. */
  subject: string;
  status: AiWorkStatus;
  createdAt: string;
  finishedAt?: string | undefined;
  provider: AiProviderId;
  model: string;
  result?: unknown;
  error?: string | undefined;
  usage?: AiUsage | undefined;
  /** What the analysis looked at (counts), for the UI. */
  scope?: Record<string, number | string> | undefined;
  /** Skills that the analyst worked with. */
  skills?: SkillRef[] | undefined;
  /** What it looked up by itself. */
  steps?: AgentStep[] | undefined;
  /** The summary as it is written, only while it runs. */
  draft?: string | undefined;
  /** Started by itself when the run failed. */
  automatic?: boolean | undefined;
}

export interface AiTurn {
  id: string;
  question: string;
  answer?: string | undefined;
  /** STOPPED: someone did not want the rest of the answer. */
  status: AiWorkStatus | "STOPPED";
  /** Execution the question is about, when it was asked from it. */
  about?: { executionId: string; label: string } | undefined;
  steps: AgentStep[];
  startedAt: string;
  finishedAt?: string | undefined;
  model?: string | undefined;
  usage?: AiUsage | undefined;
  error?: string | undefined;
}

export interface AiConversation {
  id: string;
  /** Account that asked. Without it, a conversation of an earlier version: of the whole team. */
  owner?: string | undefined;
  title: string;
  status: "IDLE" | "RUNNING";
  createdAt: string;
  updatedAt: string;
  provider: AiProviderId;
  turns: AiTurn[];
  /** Provider-level history (with native blocks), sent back on the next turn. */
  messages: AiMessage[];
}

export const INTERRUPTED_AI_MESSAGE = "The backend stopped while this analysis was running.";

export async function saveAnalysis(record: AiAnalysisRecord): Promise<void> {
  await run(`INSERT INTO ai_analyses (id, kind, subject, status, created_at, finished_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET status = excluded.status, finished_at = excluded.finished_at, data = excluded.data`, record.id, record.kind, record.subject, record.status, record.createdAt, record.finishedAt ?? null, JSON.stringify(record));
}

export async function getAnalysis(id: string): Promise<AiAnalysisRecord | undefined> {
  const row = await one("SELECT data FROM ai_analyses WHERE id = ?", id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as AiAnalysisRecord) : undefined;
}

/** How many analyses of runs started by themselves since that moment. */
export async function countAutomaticAnalyses(since: string): Promise<number> {
  const row = await one("SELECT COUNT(*) AS total FROM ai_analyses WHERE kind = 'execution' AND created_at >= ? AND data::jsonb ->> 'automatic' = 'true'", since) as { total: number | string } | undefined;
  return Number(row?.total ?? 0);
}

/** The newest analysis of each subject (any status). */
export async function latestAnalyses(kind: AiAnalysisKind, subjects: string[]): Promise<AiAnalysisRecord[]> {
  if (subjects.length === 0) {
    return [];
  }

  const rows = await all(`SELECT a.data FROM ai_analyses a
       WHERE a.kind = ? AND a.subject IN (${subjects.map(() => "?").join(", ")})
         AND a.created_at = (SELECT MAX(b.created_at) FROM ai_analyses b WHERE b.kind = a.kind AND b.subject = a.subject)`, kind, ...subjects) as { data: string }[];

  return rows.map((row) => JSON.parse(row.data) as AiAnalysisRecord);
}

export async function saveConversation(conversation: AiConversation): Promise<void> {
  await run(`INSERT INTO ai_conversations (id, status, created_at, updated_at, data)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at, data = excluded.data`, conversation.id, conversation.status, conversation.createdAt, conversation.updatedAt, JSON.stringify(conversation));
}

export async function getConversation(id: string): Promise<AiConversation | undefined> {
  const row = await one("SELECT data FROM ai_conversations WHERE id = ?", id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as AiConversation) : undefined;
}

export async function deleteConversation(id: string): Promise<void> {
  await run("DELETE FROM ai_conversations WHERE id = ?", id);
}

export async function listConversations(owner?: string, limit = 50): Promise<Pick<AiConversation, "id" | "title" | "status" | "createdAt" | "updatedAt">[]> {
  return (await all<{ data: string }>(`SELECT data FROM ai_conversations
       WHERE COALESCE(data::jsonb ->> 'owner', ?) = ? ORDER BY updated_at DESC LIMIT ?`, owner ?? "", owner ?? "", limit))
    .map((row) => {
      const conversation = JSON.parse(row.data) as AiConversation;
      return { id: conversation.id, title: conversation.title, status: conversation.status, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt };
    });
}

/** Marks as FAILED the analyses and turns a previous backend process left running. */
export async function recoverInterruptedAiWork(now: number = Date.now()): Promise<number> {
  const finishedAt = new Date(now).toISOString();
  let recovered = 0;

  for (const { data } of await all("SELECT data FROM ai_analyses WHERE status = 'RUNNING'") as { data: string }[]) {
    await saveAnalysis({ ...(JSON.parse(data) as AiAnalysisRecord), status: "FAILED", finishedAt, error: INTERRUPTED_AI_MESSAGE });
    recovered += 1;
  }

  for (const { data } of await all("SELECT data FROM ai_conversations WHERE status = 'RUNNING'") as { data: string }[]) {
    const conversation = JSON.parse(data) as AiConversation;
    await saveConversation({
      ...conversation,
      status: "IDLE",
      updatedAt: finishedAt,
      turns: conversation.turns.map((turn) => (turn.status === "RUNNING" ? { ...turn, status: "FAILED", finishedAt, error: INTERRUPTED_AI_MESSAGE } : turn)),
    });
    recovered += 1;
  }

  return recovered;
}
