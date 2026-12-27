import { useCallback, useEffect, useState } from "react";
import { FileText, Loader2, MessagesSquare, Plug, Shuffle, Stethoscope } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { recall, remember } from "../../lib/remembered";
import { api } from "../../lib/session";
import { Alert, PageHeader } from "../ui";
import { ProviderBadge, ProviderSetup, useAiStatus } from "./ai-ui";
import { AppsPanel } from "./AppsPanel";
import { ChatPanel } from "./ChatPanel";
import { ConnectAiDialog } from "./ConnectAiDialog";
import { BriefingPanel, FlakyPanel } from "./PeriodPanels";
import type { AiChoice } from "./providers";
import { TriagePanel } from "./TriagePanel";
import "./ai-chat.css";

type AiTab = "ASK" | "TRIAGE" | "FLAKY" | "BRIEFING" | "APPS";

const TABS: { id: AiTab; label: string; icon: React.ReactNode }[] = [
  { id: "ASK", label: "Chat", icon: <MessagesSquare size={15} /> },
  { id: "TRIAGE", label: "Failure analysis", icon: <Stethoscope size={15} /> },
  { id: "FLAKY", label: "Unstable tests", icon: <Shuffle size={15} /> },
  { id: "BRIEFING", label: "Quality summary", icon: <FileText size={15} /> },
  { id: "APPS", label: "Your AI apps", icon: <Plug size={15} /> },
];

/** AI Insights: a chat and agents that interpret the real results stored by Qualnexa. */
export function AiInsightsView({ executionId, tab: asked, canManage, onOpenReport }: { executionId?: string | undefined; tab?: "ASK" | "APPS" | undefined; canManage: boolean; onOpenReport: (executionId: string) => void }) {
  const [status, reloadStatus] = useAiStatus();
  const [choices, setChoices] = useState<AiChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  // Without a link to something, it opens where the person was.
  const wanted: AiTab = asked ?? (executionId ? "TRIAGE" : recall<AiTab>("ai.tab", "ASK"));
  const address = `${asked ?? ""}:${executionId ?? ""}`;
  const [shown, setShown] = useState<{ address: string; tab: AiTab } | null>(null);
  // A link to another part of this page changes the tab.
  const moved = shown?.address === address;
  const tab: AiTab = moved ? shown.tab : wanted;
  // The run of the link counts until the person changes the tab; from then on, what they chose.
  const linked = moved ? undefined : executionId;
  useEffect(() => remember("ai.tab", tab), [tab]);

  const loadChoices = useCallback(async () => {
    try {
      setChoices(await api<AiChoice[]>("/api/ai/choices"));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The AI could not be loaded.");
    }
  }, []);
  useEffect(() => { void loadChoices(); }, [loadChoices]);

  const analysis = tab !== "ASK" && tab !== "APPS";

  function change(next: AiTab) {
    // The address keeps saying what is on screen.
    window.history.replaceState(null, "", formatRoute(next === "APPS" ? { view: "AI", tab: "APPS" } : { view: "AI" }));
    setShown({ address, tab: next });
  }

  return (
    <div className="qn-page">
      <PageHeader title="AI Insights" description="Ask about your test results and understand what broke">
        {analysis && status?.ready && <ProviderBadge status={status} />}
      </PageHeader>

      <nav className="mb-4 flex gap-5 overflow-x-auto border-b border-[var(--hairline)]" role="tablist" aria-label="AI Insights">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => change(item.id)}
            className={`relative flex shrink-0 items-center gap-1.5 pb-2.5 text-[13.5px] transition-colors ${tab === item.id ? "font-semibold" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
            {item.icon}{item.label}
            {tab === item.id && <span className="qn-grow-x absolute inset-x-0 bottom-0 h-0.5 bg-[var(--accent-fill)]" />}
          </button>
        ))}
      </nav>

      <div key={tab} className="animate-fade-in">
        {tab === "APPS" ? <AppsPanel /> : tab === "ASK" ? (
          error ? <Alert onRetry={() => void loadChoices()}>{error}</Alert>
            : choices ? <ChatPanel choices={choices} canManage={canManage} executionId={asked === "ASK" ? linked : undefined} onConnect={() => setConnecting(true)} />
              : <Loader2 size={18} className="qn-late mx-auto mt-16 animate-spin text-[var(--text-quaternary)]" />
        ) : status && (
          <>
            {!status.ready && <ProviderSetup canManage={canManage} onConnect={() => setConnecting(true)} />}
            {tab === "TRIAGE" && <TriagePanel status={status} focusExecutionId={linked} onOpenReport={onOpenReport} />}
            {tab === "FLAKY" && <FlakyPanel status={status} />}
            {tab === "BRIEFING" && <BriefingPanel status={status} />}
          </>
        )}
      </div>

      {connecting && <ConnectAiDialog connected={choices ?? []} onClose={() => setConnecting(false)} onConnected={() => { void loadChoices(); reloadStatus(); }} />}
    </div>
  );
}
