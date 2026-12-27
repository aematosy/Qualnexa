import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, FileChartColumn, History, Loader2, MessageSquarePlus, Plus, Search, Square, Trash2, TriangleAlert, X } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { recall, remember, useRemembered } from "../../lib/remembered";
import { api } from "../../lib/session";
import type { AgentStep, AiConversation, AiConversationSummary, AiTurn } from "../../types/ai";
import type { ExecutionJob } from "../../types/execution-job";
import { Logo } from "../shell/Logo";
import { Alert, CopyButton } from "../ui";
import { ChatStart } from "./ChatStart";
import { Markdown } from "./ai-ui";
import { ProviderMark, type AiChoice } from "./providers";
import { DOING } from "./tool-names";
import "./ai-chat.css";

const SUGGESTIONS = ["What failed today, and why?", "Which project was least stable this week?", "Which tests fail most, and since when?", "Summarize quality over the last 7 days"];
const ABOUT_FAILED = ["Why did it fail?", "Is it a bug of the product or of the test?", "Has it failed like this before?"];
const ABOUT_PASSED = ["Summarize this run", "Which tests were the slowest?", "Compare it with the previous runs"];
const LAST_CHOICE = "qualnexa.chat.ai";

interface About { executionId: string; label: string; failed: boolean }

function Steps({ steps, live }: { steps: AgentStep[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;
  const names = [...new Set(steps.map((step) => DOING[step.tool]?.[1] ?? step.tool))];
  return (
    <div className="mb-2 text-[12.5px] text-[var(--text-tertiary)]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex max-w-full items-center gap-1.5 rounded-control py-0.5 transition-colors hover:text-[var(--text-primary)]">
        <Search size={13} className="shrink-0" /><span className="truncate">{live ? "Looking at" : "Looked at"}: {names.join(", ").toLowerCase()}</span><ChevronDown size={13} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ol className="qc-steps">
          {steps.map((step, index) => (
            <li key={index}><span data-ok={step.ok} /><span className="font-medium text-[var(--text-secondary)]">{DOING[step.tool]?.[1] ?? step.tool}</span>
              <code className="min-w-0 truncate font-mono text-[11px]">{step.ok ? Object.values((step.input ?? {}) as Record<string, unknown>).flat().join(" · ") : step.summary}</code></li>
          ))}
        </ol>
      )}
    </div>
  );
}

const PATIENCE = 20;

/** What it is doing and, when it takes a while, for how long. */
function Waiting({ turn }: { turn: AiTurn }) {
  const [seconds, setSeconds] = useState(0);
  const last = turn.steps.at(-1);

  useEffect(() => {
    // Since it is seen: the clock of the server may differ.
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div>
      <p className="qc-thinking"><span role="status">{last ? DOING[last.tool]?.[0] ?? "Working" : "Reading your results"}</span>{seconds >= 4 && <span className="tabular-nums"> · {seconds} s</span>}</p>
      {seconds >= PATIENCE && <p className="mt-1 text-[12.5px] text-[var(--text-tertiary)]">{turn.model} is slow to answer now. You can wait, or stop it and choose another AI.</p>}
    </div>
  );
}

const tookOf = (turn: AiTurn) => (turn.finishedAt ? Math.max(1, Math.round((Date.parse(turn.finishedAt) - Date.parse(turn.startedAt)) / 1000)) : undefined);

function Turn({ turn, onRetry }: { turn: AiTurn; onRetry?: (() => void) | undefined }) {
  const running = turn.status === "RUNNING";
  const took = tookOf(turn);
  return (
    <article className="qc-turn">
      <div className="qc-question">
        {turn.about && <a href={formatRoute({ view: "RUN", executionId: turn.about.executionId })} className="mb-1 flex items-center gap-1.5 text-[12px] text-[var(--text-tertiary)] hover:text-[var(--accent-strong)]"><FileChartColumn size={12} />Run of {turn.about.label}</a>}
        {turn.question}
      </div>
      <div className="flex gap-3">
        <span className="mt-0.5 shrink-0" data-thinking={running} aria-hidden><Logo size={26} /></span>
        <div className="min-w-0 flex-1">
          <Steps steps={turn.steps} live={running} />
          {turn.answer && <div className="qc-answer" data-writing={running}><Markdown text={turn.answer} /></div>}
          {running && !turn.answer && <Waiting turn={turn} />}
          {turn.status === "FAILED" && <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--badge-red-text)]"><TriangleAlert size={14} className="shrink-0" /><span className="min-w-0 flex-1 break-words">{turn.error}</span>{onRetry && <button type="button" onClick={onRetry} className="qn-btn qn-btn-secondary qn-btn-sm">Try again</button>}</div>}
          {!running && (turn.answer || turn.status === "STOPPED") && (
            <footer className="mt-2 flex items-center gap-1.5 text-[11.5px] text-[var(--text-quaternary)]">{turn.answer && <CopyButton value={turn.answer} label="Copy the answer" />}{turn.status === "STOPPED" && <span>You stopped it ·</span>}<span>{turn.model}{took ? ` · ${took} s` : ""}</span></footer>
          )}
        </div>
      </div>
    </article>
  );
}

function ChoiceMenu({ choices, value, canManage, onChange, onConnect }: { choices: AiChoice[]; value: AiChoice | undefined; canManage: boolean; onChange: (provider: string) => void; onConnect: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  if (!value) return null;
  return (
    <div ref={box} className="relative min-w-0">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`AI that answers: ${value.label}`} onClick={() => setOpen(!open)} className="qc-choice"><ProviderMark provider={value.provider} size={20} /><span className="truncate">{value.label}</span><ChevronDown size={13} className="shrink-0" /></button>
      {open && (
        <div role="menu" className="qc-menu">
          {choices.map((choice) => (
            <button key={choice.provider} type="button" role="menuitemradio" aria-checked={choice.provider === value.provider} onClick={() => { onChange(choice.provider); setOpen(false); }}>
              <ProviderMark provider={choice.provider} size={26} /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{choice.label}</span><span className="block truncate text-[11.5px] text-[var(--text-tertiary)]">{choice.model === "auto" ? "Chooses the model" : choice.model}</span></span>
              {choice.provider === value.provider && <Check size={15} className="text-[var(--accent-strong)]" />}
            </button>
          ))}
          {canManage && <button type="button" role="menuitem" onClick={() => { setOpen(false); onConnect(); }} className="border-t border-[var(--hairline)] text-[13px] font-medium"><span className="grid h-[26px] w-[26px] place-items-center"><Plus size={15} /></span>Connect another AI</button>}
        </div>
      )}
    </div>
  );
}

export function ChatPanel({ choices, canManage, executionId, onConnect }: { choices: AiChoice[]; canManage: boolean; executionId?: string | undefined; onConnect: () => void }) {
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [conversation, setConversation] = useState<AiConversation | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraft] = useRemembered("ai.chat.draft", "");
  // The conversation that was open, until it loads.
  const [restoring, setRestoring] = useState(() => (executionId ? null : recall<string | null>("ai.chat.conversation", null)));
  const [about, setAbout] = useRemembered<About | null>("ai.chat.about", null);
  const [chosen, setChosen] = useState(() => localStorage.getItem(LAST_CHOICE) ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const scroller = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const following = useRef(true);

  const choice = choices.find((item) => item.provider === chosen) ?? choices[0];
  const running = conversation?.status === "RUNNING";
  const id = conversation?.id;

  const loadList = useCallback(async () => {
    await api<AiConversationSummary[]>("/api/ai/conversations").then(setConversations).catch(() => undefined);
  }, []);
  useEffect(() => { if (!running) void loadList(); }, [running, loadList]);

  useEffect(() => { if (!restoring) remember("ai.chat.conversation", id); }, [id, restoring]);
  useEffect(() => {
    if (!restoring) return;
    let stopped = false;
    // Deleted meanwhile: a new chat.
    api<AiConversation>(`/api/ai/conversations/${encodeURIComponent(restoring)}`).then((next) => { if (!stopped) setConversation(next); }).catch(() => undefined)
      .finally(() => { if (!stopped) setRestoring(null); });
    return () => { stopped = true; };
  }, [restoring]);

  // The run that the question is about.
  useEffect(() => {
    if (!executionId) return;
    let stopped = false;
    api<ExecutionJob>(`/api/executions/jobs/${encodeURIComponent(executionId)}`).then((job) => {
      if (stopped) return;
      setRestoring(null);
      setConversation(null);
      setAbout({ executionId, label: job.projectName, failed: !["PASSED", "RUNNING", "QUEUED"].includes(job.status) });
      input.current?.focus();
    }).catch((cause: unknown) => { if (!stopped) setError(cause instanceof Error ? cause.message : "The run could not be loaded."); });
    return () => { stopped = true; };
  }, [executionId, setAbout]);

  // The answer as it is written.
  useEffect(() => {
    if (!id || !running) return;
    const change = (update: (turn: AiTurn) => AiTurn) => setConversation((current) => (current?.id === id ? { ...current, turns: current.turns.map((turn, index) => (index === current.turns.length - 1 ? update(turn) : turn)) } : current));
    const reload = () => api<AiConversation>(`/api/ai/conversations/${id}`).then((next) => setConversation((current) => (current?.id === id ? next : current)));
    const events = new EventSource(`/api/ai/conversations/${id}/live`);
    events.addEventListener("steps", (event) => { const steps = JSON.parse((event as MessageEvent<string>).data) as AgentStep[]; change((turn) => ({ ...turn, steps })); });
    events.addEventListener("text", (event) => {
      const piece = JSON.parse((event as MessageEvent<string>).data) as { text: string; restart?: boolean };
      change((turn) => ({ ...turn, answer: piece.restart ? piece.text : `${turn.answer ?? ""}${piece.text}` }));
    });
    events.addEventListener("done", () => { events.close(); void reload().catch(() => undefined); });
    // Also when the server restarted, or the connection does not let the answer arrive little by little.
    const timer = window.setInterval(() => void reload().catch(() => undefined), 5_000);
    return () => { events.close(); window.clearInterval(timer); };
  }, [id, running]);

  const last = conversation?.turns.at(-1);
  useEffect(() => {
    const box = scroller.current;
    if (box && following.current) box.scrollTop = box.scrollHeight;
  }, [id, conversation?.turns.length, last?.answer, last?.steps.length, last?.status]);

  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 180)}px`;
  }, [draft]);

  function follow() {
    following.current = true;
    setAtEnd(true);
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }

  function restart() {
    setRestoring(null);
    setConversation(null);
    setAbout(null);
    setError(null);
    setHistoryOpen(false);
    input.current?.focus();
  }

  async function open(next: string) {
    setRestoring(null);
    setHistoryOpen(false);
    setError(null);
    setAbout(null);
    following.current = true;
    try {
      setConversation(await api<AiConversation>(`/api/ai/conversations/${next}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The conversation could not be opened.");
    }
  }

  async function remove(item: AiConversationSummary) {
    try {
      await api(`/api/ai/conversations/${item.id}`, { method: "DELETE" });
      if (item.id === id) restart();
      await loadList();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be deleted.");
    }
  }

  async function send(text: string, retryOf?: AiTurn) {
    const message = text.trim();
    if (!message || running || sending || restoring || !choice) return;
    setSending(true);
    setError(null);
    following.current = true;
    const run = retryOf ? retryOf.about?.executionId : about?.executionId;
    try {
      const next = await api<AiConversation>(id ? `/api/ai/conversations/${id}/messages` : "/api/ai/conversations", {
        method: "POST", body: JSON.stringify({ message, provider: choice.provider, ...(run ? { executionId: run } : {}) }),
      });
      setConversation(next);
      setDraft("");
      setAbout(null);
    } catch (cause) {
      setDraft(message);
      setError(cause instanceof Error ? cause.message : "The question could not be sent.");
    } finally {
      setSending(false);
    }
  }

  async function stop() {
    if (id) await api(`/api/ai/conversations/${id}/stop`, { method: "POST" }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "It could not be stopped."));
  }

  const ideas = about ? (about.failed ? ABOUT_FAILED : ABOUT_PASSED) : SUGGESTIONS;

  return (
    <div className="qc-chat panel rounded-panel" data-alone={choices.length === 0 && conversations.length === 0}>
      <aside className="qc-history" data-open={historyOpen} aria-label="Conversations">
        <button type="button" onClick={restart} className="qn-btn qn-btn-secondary w-full"><MessageSquarePlus size={15} />New chat</button>
        <ul>
          {conversations.map((item) => (
            <li key={item.id} data-active={item.id === id}>
              <button type="button" onClick={() => void open(item.id)} title={item.title} className="truncate">{item.title}</button>
              {item.status !== "RUNNING" && <button type="button" onClick={() => void remove(item)} aria-label={`Delete ${item.title}`} className="qc-delete"><Trash2 size={13} /></button>}
            </li>
          ))}
        </ul>
        {conversations.length === 0 && <p className="px-2 text-[12px] text-[var(--text-quaternary)]">Your chats are kept here. Only you see them.</p>}
      </aside>
      {historyOpen && <button type="button" aria-label="Close the list" className="qc-shade" onClick={() => setHistoryOpen(false)} />}

      <section className="qc-main">
        <div className="qc-bar"><button type="button" onClick={() => setHistoryOpen(true)} className="qn-btn qn-btn-ghost qn-btn-sm"><History size={14} />Chats</button><button type="button" onClick={restart} className="qn-btn qn-btn-ghost qn-btn-sm"><MessageSquarePlus size={14} />New</button></div>
        <div ref={scroller} className="qc-scroll" onScroll={(event) => {
          const box = event.currentTarget;
          following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
          setAtEnd(following.current);
        }}>
          {conversation ? (
            <div className="qc-column">{conversation.turns.map((turn, index) => <Turn key={turn.id} turn={turn} onRetry={index === conversation.turns.length - 1 && choice ? () => void send(turn.question, turn) : undefined} />)}</div>
          ) : restoring ? <div className="qc-column"><div className="qn-skeleton h-24 rounded-panel" /></div> : choices.length === 0 ? <ChatStart about={about} canManage={canManage} onConnect={onConnect} /> : (
            <div className="qc-welcome">
              <Logo size={46} />
              <h2>{about ? `Ask about this run of ${about.label}` : "What do you want to know?"}</h2>
              <ul className="qn-stagger">{ideas.map((idea) => <li key={idea}><button type="button" disabled={sending} onClick={() => void send(idea)}>{idea}</button></li>)}</ul>
            </div>
          )}
        </div>

        {choices.length > 0 && (
          <div className="qc-column qc-foot">
            {!atEnd && conversation && <button type="button" onClick={follow} aria-label="Go to the end" className="qc-down"><ArrowDown size={16} /></button>}
            {error && <Alert className="mb-2">{error}</Alert>}
            <form className="qc-composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
              {about && <span className="qc-about"><FileChartColumn size={13} />Run of {about.label}<button type="button" onClick={() => setAbout(null)} aria-label="Do not ask about this run"><X size={12} /></button></span>}
              <textarea ref={input} rows={1} maxLength={4000} aria-label="Your question" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ask about failures, unstable tests, projects…"
                onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(draft); } }} />
              <div className="flex items-center justify-between gap-2">
                <ChoiceMenu choices={choices} value={choice} canManage={canManage} onConnect={onConnect} onChange={(provider) => { setChosen(provider); localStorage.setItem(LAST_CHOICE, provider); }} />
                {running ? <button type="button" onClick={() => void stop()} aria-label="Stop" title="Stop" className="qc-send"><Square size={12} fill="currentColor" /></button>
                  : <button type="submit" disabled={!draft.trim() || sending} aria-label="Send" title="Send" className="qc-send">{sending ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={17} />}</button>}
              </div>
            </form>
            <p className="mt-1.5 text-center text-[11.5px] text-[var(--text-quaternary)]">{choice?.external ? "What it needs of your runs is sent to this AI, with secrets hidden. It can be wrong." : "It runs in your own server. It can be wrong."}</p>
          </div>
        )}
      </section>
    </div>
  );
}
