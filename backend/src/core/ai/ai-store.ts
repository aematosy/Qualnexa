import {
  getDatabase,
} from "../../infrastructure/persistence/database.js";

import type {
  AgentStep,
} from "./agent-loop.js";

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
}

export interface AiTurn {
  id: string;
  question: string;
  answer?: string | undefined;
  status: AiWorkStatus;
  steps: AgentStep[];
  startedAt: string;
  finishedAt?: string | undefined;
  model?: string | undefined;
  usage?: AiUsage | undefined;
  error?: string | undefined;
}

export interface AiConversation {
  id: string;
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

export function saveAnalysis(record: AiAnalysisRecord): void {
  getDatabase()
    .prepare(
      `INSERT INTO ai_analyses (id, kind, subject, status, created_at, finished_at, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET status = excluded.status, finished_at = excluded.finished_at, data = excluded.data`,
    )
    .run(record.id, record.kind, record.subject, record.status, record.createdAt, record.finishedAt ?? null, JSON.stringify(record));
}

export function getAnalysis(id: string): AiAnalysisRecord | undefined {
  const row = getDatabase().prepare("SELECT data FROM ai_analyses WHERE id = ?").get(id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as AiAnalysisRecord) : undefined;
}

/** The newest analysis of each subject (any status). */
export function latestAnalyses(kind: AiAnalysisKind, subjects: string[]): AiAnalysisRecord[] {
  if (subjects.length === 0) {
    return [];
  }

  const rows = getDatabase()
    .prepare(
      `SELECT a.data FROM ai_analyses a
       WHERE a.kind = ? AND a.subject IN (${subjects.map(() => "?").join(", ")})
         AND a.created_at = (SELECT MAX(b.created_at) FROM ai_analyses b WHERE b.kind = a.kind AND b.subject = a.subject)`,
    )
    .all(kind, ...subjects) as { data: string }[];

  return rows.map((row) => JSON.parse(row.data) as AiAnalysisRecord);
}

export function saveConversation(conversation: AiConversation): void {
  getDatabase()
    .prepare(
      `INSERT INTO ai_conversations (id, status, created_at, updated_at, data)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at, data = excluded.data`,
    )
    .run(conversation.id, conversation.status, conversation.createdAt, conversation.updatedAt, JSON.stringify(conversation));
}

export function getConversation(id: string): AiConversation | undefined {
  const row = getDatabase().prepare("SELECT data FROM ai_conversations WHERE id = ?").get(id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as AiConversation) : undefined;
}

export function listConversations(limit = 30): Pick<AiConversation, "id" | "title" | "status" | "createdAt" | "updatedAt">[] {
  return (getDatabase()
    .prepare("SELECT data FROM ai_conversations ORDER BY updated_at DESC LIMIT ?")
    .all(limit) as { data: string }[])
    .map((row) => {
      const conversation = JSON.parse(row.data) as AiConversation;
      return { id: conversation.id, title: conversation.title, status: conversation.status, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt };
    });
}

/** Marks as FAILED the analyses and turns a previous backend process left running. */
export function recoverInterruptedAiWork(now: number = Date.now()): number {
  const finishedAt = new Date(now).toISOString();
  const db = getDatabase();
  let recovered = 0;

  for (const { data } of db.prepare("SELECT data FROM ai_analyses WHERE status = 'RUNNING'").all() as { data: string }[]) {
    saveAnalysis({ ...(JSON.parse(data) as AiAnalysisRecord), status: "FAILED", finishedAt, error: INTERRUPTED_AI_MESSAGE });
    recovered += 1;
  }

  for (const { data } of db.prepare("SELECT data FROM ai_conversations WHERE status = 'RUNNING'").all() as { data: string }[]) {
    const conversation = JSON.parse(data) as AiConversation;
    saveConversation({
      ...conversation,
      status: "IDLE",
      updatedAt: finishedAt,
      turns: conversation.turns.map((turn) => (turn.status === "RUNNING" ? { ...turn, status: "FAILED", finishedAt, error: INTERRUPTED_AI_MESSAGE } : turn)),
    });
    recovered += 1;
  }

  return recovered;
}
