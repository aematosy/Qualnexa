/** AI Insights API (/api/ai/*). Credentials never reach the frontend. */
/** An id of the backend provider catalog (anthropic, openai, gemini, github, ollama…). */
export type AiProviderId = string;
export type AiWorkStatus = "RUNNING" | "COMPLETED" | "FAILED";

export interface AiStatus {
  provider: AiProviderId;
  model?: string;
  baseUrl?: string;
  ready: boolean;
  detail: string;
  external: boolean;
  label?: string;
  structured?: "json_schema" | "json_object" | "prompt";
  tools?: "yes" | "model-dependent";
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiAnalysis<Result = unknown> {
  id: string;
  kind: "execution" | "flaky" | "briefing";
  subject: string;
  status: AiWorkStatus;
  createdAt: string;
  finishedAt?: string;
  provider: AiProviderId;
  model: string;
  result?: Result;
  error?: string;
  usage?: AiUsage;
  scope?: Record<string, number | string>;
  /** Skills that the analyst worked with. */
  skills?: { id: string; title: string }[];
  /** What it looked up by itself. */
  steps?: AgentStep[];
  /** The summary as it is written, only while it runs. */
  draft?: string;
  /** Started by itself when the run failed. */
  automatic?: boolean;
}

export type Verdict = "PRODUCT_BUG" | "TEST_BUG" | "ENVIRONMENT" | "TEST_DATA" | "FLAKY" | "INFRASTRUCTURE" | "UNKNOWN";
export type Level = "LOW" | "MEDIUM" | "HIGH";

export interface TriageResult {
  summary: string;
  risk: Level;
  findings: {
    test: string;
    catalogTestId: string;
    verdict: Verdict;
    confidence: number;
    rootCause: string;
    evidence: string[];
    suggestedFix: string;
    owner: "DEVELOPMENT" | "QA" | "DEVOPS" | "DATA";
  }[];
  nextSteps: string[];
}

export interface FlakyResult {
  summary: string;
  tests: {
    test: string;
    catalogTestId: string;
    likelyCause: "TIMING" | "ORDER_DEPENDENCY" | "SHARED_STATE" | "EXTERNAL_SERVICE" | "TEST_DATA" | "ENVIRONMENT" | "UNKNOWN";
    confidence: number;
    explanation: string;
    stabilization: string;
    quarantine: boolean;
  }[];
}

export interface BriefingResult {
  headline: string;
  healthScore: number | null;
  facts: { runs: number; passRate: number | null; previousPassRate: number | null; tests: number; testPassRate: number | null };
  summary: string;
  highlights: string[];
  risks: { title: string; detail: string; severity: Level }[];
  recommendations: { title: string; detail: string; impact: Level }[];
}

export interface AgentStep {
  tool: string;
  input: unknown;
  ok: boolean;
  summary: string;
  durationMs: number;
}

export interface AiTurn {
  id: string;
  question: string;
  answer?: string;
  /** STOPPED: someone did not want the rest. */
  status: AiWorkStatus | "STOPPED";
  about?: { executionId: string; label: string };
  steps: AgentStep[];
  startedAt: string;
  finishedAt?: string;
  model?: string;
  usage?: AiUsage;
  error?: string;
}

export interface AiConversation {
  id: string;
  title: string;
  status: "IDLE" | "RUNNING";
  createdAt: string;
  updatedAt: string;
  provider: AiProviderId;
  turns: AiTurn[];
}

export type AiConversationSummary = Pick<AiConversation, "id" | "title" | "status" | "createdAt" | "updatedAt">;
