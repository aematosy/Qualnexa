import {
  useEffect,
  useState,
} from "react";

import {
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

import { PageHeader } from "../ui";

/** AI Insights: agents that interpret the real results stored by Qualnexa. */
export function AiInsightsView({ focusExecutionId, onOpenReport }: { focusExecutionId?: string | null; onOpenReport: (executionId: string) => void }) {
  const status = useAiStatus();
  const [tab, setTab] = useState<AiTab>("TRIAGE");

  useEffect(() => {
    if (focusExecutionId) setTab("TRIAGE");
  }, [focusExecutionId]);

  return (
    <div className="qn-page">
      <PageHeader title="AI Insights" description="Agents that read your failures, test code and history to explain what broke and what to do next">
        {status ? <span className="flex flex-col items-end gap-1"><ProviderBadge status={status} /><PrivacyNote status={status} /></span> : <span className="qn-late inline-flex items-center gap-2 text-[12.5px] text-[var(--text-quaternary)]"><Loader2 size={14} className="animate-spin" />Checking the AI provider</span>}
      </PageHeader>

      <nav className="mb-5 flex gap-5 overflow-x-auto border-b border-[var(--hairline)]" role="tablist" aria-label="AI Insights">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} title={item.description} onClick={() => setTab(item.id)}
            className={`relative flex shrink-0 items-center gap-1.5 pb-2.5 text-[13.5px] transition-colors ${tab === item.id ? "font-semibold" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
            {item.icon}{item.label}
            {tab === item.id && <span className="qn-grow-x absolute inset-x-0 bottom-0 h-0.5 bg-[var(--accent-fill)]" />}
          </button>
        ))}
      </nav>

      {status && !status.ready && <div className="mb-6"><ProviderSetup status={status} /></div>}

      {status && (
        <div key={tab} className="animate-fade-in">
          {tab === "TRIAGE" && <TriagePanel status={status} focusExecutionId={focusExecutionId} onOpenReport={onOpenReport} />}
          {tab === "FLAKY" && <FlakyPanel status={status} />}
          {tab === "BRIEFING" && <BriefingPanel status={status} />}
          {tab === "ASK" && <AssistantPanel status={status} />}
        </div>
      )}
    </div>
  );
}
