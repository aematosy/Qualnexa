import {
  useEffect,
  useState,
} from "react";

import {
  Bot,
  FileText,
  Loader2,
  MessagesSquare,
  Shuffle,
  Stethoscope,
} from "lucide-react";

import {
  PrivacyNote,
  ProviderBadge,
  ProviderSetup,
  useAiStatus,
} from "./ai-ui";

import {
  TriagePanel,
} from "./TriagePanel";

import {
  BriefingPanel,
  FlakyPanel,
} from "./PeriodPanels";

import {
  AssistantPanel,
} from "./AssistantPanel";

export type AiTab = "TRIAGE" | "FLAKY" | "BRIEFING" | "ASK";

const TABS: { id: AiTab; label: string; icon: React.ReactNode; description: string }[] = [
  { id: "TRIAGE", label: "Failure triage", icon: <Stethoscope size={15} />, description: "Root cause and fix for each failed execution" },
  { id: "FLAKY", label: "Unstable tests", icon: <Shuffle size={15} />, description: "Why tests flip between pass and fail" },
  { id: "BRIEFING", label: "Quality briefing", icon: <FileText size={15} />, description: "Executive summary of a period" },
  { id: "ASK", label: "Ask Qualnexa", icon: <MessagesSquare size={15} />, description: "Chat with an agent over your results" },
];

/** AI Insights: agents that interpret the real results stored by Qualnexa. */
export function AiInsightsView({ focusExecutionId, onOpenReport }: { focusExecutionId?: string | null; onOpenReport: (executionId: string) => void }) {
  const status = useAiStatus();
  const [tab, setTab] = useState<AiTab>("TRIAGE");

  useEffect(() => {
    if (focusExecutionId) setTab("TRIAGE");
  }, [focusExecutionId]);

  return (
    <>
      <section className="relative mb-6 overflow-hidden rounded-[26px] border border-[var(--info-panel-border)] p-6" style={{ background: "var(--info-panel-bg)" }}>
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#af52de] opacity-[0.12] blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-[var(--accent-strong)] opacity-[0.10] blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-soft-border)] bg-[var(--surface)]/70 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-strong)]">
              <Bot size={12} />
              AI agents
            </div>
            <h2 className="text-[28px] font-semibold tracking-tight text-[var(--info-panel-text)]">AI Insights</h2>
            <p className="mt-1 max-w-2xl text-[13px] leading-6 text-[var(--info-panel-muted)]">
              Agents that read your real failures, test code, history and logs to explain what broke, why, and what to do next — for every framework Qualnexa runs.
            </p>
          </div>
          {status ? (
            <div className="flex flex-col items-end gap-1.5">
              <ProviderBadge status={status} />
              <PrivacyNote status={status} />
            </div>
          ) : (
            <span className="inline-flex items-center gap-2 text-[12px] text-[var(--text-quaternary)]"><Loader2 size={14} className="animate-spin" />Checking AI provider…</span>
          )}
        </div>

        <nav className="relative mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="tablist">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-[16px] border px-4 py-3 text-left transition ${tab === item.id ? "border-[var(--accent-soft-border)] bg-[var(--surface)] shadow-[0_6px_18px_rgba(10,132,255,0.12)]" : "border-transparent bg-[var(--surface)]/45 hover:bg-[var(--surface)]/80"}`}
            >
              <div className={`flex items-center gap-2 text-[13px] font-semibold ${tab === item.id ? "text-[var(--accent-strong)]" : "text-[var(--text-primary)]"}`}>{item.icon}{item.label}</div>
              <div className="mt-0.5 text-[11.5px] text-[var(--text-tertiary)]">{item.description}</div>
            </button>
          ))}
        </nav>
      </section>

      {status && !status.ready && <div className="mb-6"><ProviderSetup status={status} /></div>}

      {status && (
        <>
          {tab === "TRIAGE" && <TriagePanel status={status} focusExecutionId={focusExecutionId} onOpenReport={onOpenReport} />}
          {tab === "FLAKY" && <FlakyPanel status={status} />}
          {tab === "BRIEFING" && <BriefingPanel status={status} />}
          {tab === "ASK" && <AssistantPanel status={status} />}
        </>
      )}
    </>
  );
}
