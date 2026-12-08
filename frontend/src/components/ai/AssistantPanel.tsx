import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Bot,
  ChevronRight,
  MessageSquarePlus,
  Send,
  TriangleAlert,
  User,
  Wrench,
} from "lucide-react";

import type {
  AgentStep,
  AiConversation,
  AiConversationSummary,
  AiStatus,
  AiTurn,
} from "../../types/ai";

import {
  formatTokens,
  Markdown,
  postJson,
  PrivacyNote,
  Thinking,
  usePolling,
} from "./ai-ui";

const SUGGESTIONS = [
  "¿Qué falló hoy y por qué?",
  "¿Qué proyecto está más inestable esta semana?",
  "Resume la calidad de los últimos 7 días",
  "¿Qué tests fallan más y desde cuándo?",
  "Compara Karate y Playwright en pass rate",
];

const TOOL_LABEL: Record<string, string> = {
  list_projects: "Listed projects",
  quality_overview: "Read quality overview",
  list_executions: "Listed executions",
  get_execution: "Read execution",
  get_test_history: "Read test history",
  get_test_source: "Read test source",
  get_execution_logs: "Read execution log",
  search_failures: "Searched failures",
  get_ai_triage: "Read saved AI triage",
};

function StepTrace({ steps, live }: { steps: AgentStep[]; live: boolean }) {
  const [open, setOpen] = useState(false);

  if (steps.length === 0) {
    return null;
  }

  return (
    <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--fill-quinary)]">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11.5px] text-[var(--text-tertiary)]">
        <Wrench size={12} />
        {live ? "Using tools" : "Used"} {steps.length} tool{steps.length === 1 ? "" : "s"}
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {steps.slice(-4).map((step, index) => (
            <span key={index} className={`rounded-full px-1.5 py-px font-mono text-[10px] ${step.ok ? "bg-[var(--fill-tertiary)]" : "bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]"}`}>{step.tool}</span>
          ))}
        </span>
        <ChevronRight size={13} className={`transition ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ol className="space-y-1.5 border-t border-[var(--hairline)] px-3 py-2">
          {steps.map((step, index) => (
            <li key={index} className="text-[11px]">
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 rounded-full ${step.ok ? "bg-[var(--status-passed)]" : "bg-[var(--status-failed)]"}`} />
                <span className="font-semibold text-[var(--text-secondary)]">{TOOL_LABEL[step.tool] ?? step.tool}</span>
                <span className="font-mono text-[10.5px] text-[var(--text-quaternary)]">{JSON.stringify(step.input).slice(0, 90)}</span>
                <span className="ml-auto tabular-nums text-[var(--text-quaternary)]">{step.durationMs} ms</span>
              </div>
              {!step.ok && <div className="pl-3.5 text-[var(--badge-red-text)]">{step.summary}</div>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Turn({ turn }: { turn: AiTurn }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2.5">
        <div className="max-w-[80%] rounded-[18px] rounded-tr-[6px] bg-[var(--accent-strong)] px-4 py-2.5 text-[13px] leading-6 text-white">{turn.question}</div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-tertiary)] text-[var(--text-secondary)]"><User size={15} /></span>
      </div>

      <div className="flex gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]"><Bot size={15} /></span>
        <div className="min-w-0 flex-1 space-y-2">
          <StepTrace steps={turn.steps} live={turn.status === "RUNNING"} />
          {turn.status === "RUNNING" && (
            <Thinking label={turn.steps.length > 0 ? `${TOOL_LABEL[turn.steps.at(-1)?.tool ?? ""] ?? "Working"}… analyzing` : "Looking up your results…"} since={turn.startedAt} />
          )}
          {turn.status === "FAILED" && (
            <div className="flex items-center gap-2 rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{turn.error}</div>
          )}
          {turn.status === "COMPLETED" && turn.answer && (
            <div className="rounded-[18px] rounded-tl-[6px] border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3">
              <Markdown text={turn.answer} />
              <div className="mt-2 text-[10.5px] text-[var(--text-quaternary)]">{turn.model} · {formatTokens(turn.usage)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AssistantPanel({ status }: { status: AiStatus }) {
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [conversation, setConversation] = useState<AiConversation | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement | null>(null);

  const loadList = useCallback(async () => {
    const response = await fetch("/api/ai/conversations");
    if (response.ok) setConversations((await response.json()) as AiConversationSummary[]);
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    const response = await fetch(`/api/ai/conversations/${id}`);
    if (response.ok) setConversation((await response.json()) as AiConversation);
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const running = conversation?.status === "RUNNING";
  const poll = useCallback(() => {
    if (conversation) void loadConversation(conversation.id);
  }, [conversation, loadConversation]);
  usePolling(poll, running);

  useEffect(() => {
    if (!running) void loadList();
  }, [running, loadList]);

  const lastTurn = conversation?.turns.at(-1);
  const scrollKey = `${conversation?.turns.length ?? 0}:${lastTurn?.status ?? ""}:${lastTurn?.steps.length ?? 0}`;

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [scrollKey]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || running) return;
    setError(null);
    setDraft("");

    try {
      const next = conversation
        ? await postJson<AiConversation>(`/api/ai/conversations/${conversation.id}/messages`, { message })
        : await postJson<AiConversation>("/api/ai/conversations", { message });
      setConversation(next);
    } catch (cause) {
      setDraft(message);
      setError(cause instanceof Error ? cause.message : "Unable to send the question.");
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="glass-panel max-h-[720px] overflow-y-auto rounded-[20px] border border-[var(--hairline)] p-2">
        <button type="button" onClick={() => { setConversation(null); setError(null); }} className="mb-2 flex w-full items-center gap-2 rounded-[12px] px-3 py-2 text-[12.5px] font-semibold text-[var(--accent-strong)] transition hover:bg-[var(--accent-soft-surface)]">
          <MessageSquarePlus size={15} />
          New conversation
        </button>
        <ul className="space-y-0.5">
          {conversations.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => void loadConversation(item.id)} className={`w-full truncate rounded-[12px] px-3 py-2 text-left text-[12px] transition ${conversation?.id === item.id ? "bg-[var(--fill-tertiary)] font-semibold" : "text-[var(--text-secondary)] hover:bg-[var(--fill-quaternary)]"}`} title={item.title}>
                {item.title}
              </button>
            </li>
          ))}
          {conversations.length === 0 && <li className="px-3 py-2 text-[11.5px] text-[var(--text-quaternary)]">No conversations yet.</li>}
        </ul>
      </aside>

      <section className="glass-panel flex min-h-[620px] min-w-0 flex-col rounded-[22px] border border-[var(--hairline)]">
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {!conversation && (
            <div className="mx-auto max-w-xl py-10 text-center">
              <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[16px] bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]"><Bot size={22} /></span>
              <h3 className="text-[18px] font-semibold tracking-tight">Ask Qualnexa</h3>
              <p className="mt-1.5 text-[12.5px] leading-6 text-[var(--text-tertiary)]">An agent that looks up your real executions, failures, test history, source code and logs with read-only tools, and explains what it finds.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} type="button" disabled={!status.ready} onClick={() => void send(suggestion)} className="rounded-full border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 py-1.5 text-[12px] text-[var(--text-secondary)] transition hover:border-[var(--accent-soft-border)] hover:text-[var(--accent-strong)] disabled:opacity-40">
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
          {conversation?.turns.map((turn) => <Turn key={turn.id} turn={turn} />)}
          <div ref={bottom} />
        </div>

        <div className="border-t border-[var(--hairline)] p-3">
          {error && <div className="mb-2 flex items-center gap-2 text-[12px] text-[var(--badge-red-text)]"><TriangleAlert size={13} />{error}</div>}
          <form onSubmit={(event) => { event.preventDefault(); void send(draft); }} className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              rows={2}
              disabled={!status.ready}
              placeholder={status.ready ? "Ask about failures, flaky tests, projects, trends… (Enter to send)" : "Configure an AI provider to ask questions"}
              className="min-h-[44px] flex-1 resize-none rounded-[14px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] outline-none transition focus:border-[var(--accent-strong)] disabled:opacity-50"
            />
            <button type="submit" disabled={!status.ready || running || !draft.trim()} aria-label="Send" className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[var(--accent-strong)] text-white transition hover:bg-[var(--accent-strong-hover)] disabled:opacity-40">
              <Send size={16} />
            </button>
          </form>
          <div className="mt-1.5"><PrivacyNote status={status} /></div>
        </div>
      </section>
    </div>
  );
}
