import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";

import { formatRoute } from "../../lib/app-route";
import { api } from "../../lib/session";
import type { AiAnalysis, TriageResult } from "../../types/ai";
import { Alert } from "../ui";
import { useAiStatus, usePolling } from "./ai-ui";
import { Investigation } from "./Investigation";
import { PdfButton } from "./PdfButton";
import { TriageResultView } from "./TriageResult";

/** The analyst inside the report of a run that failed: it arrives by itself, or it is asked for. */
export function RunAnalysis({ executionId, finishedAt }: { executionId: string; finishedAt?: string | undefined }) {
  const [status] = useAiStatus();
  const [analysis, setAnalysis] = useState<AiAnalysis<TriageResult> | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [latest] = await api<AiAnalysis<TriageResult>[]>(`/api/ai/analyses/latest?kind=execution&subjects=${encodeURIComponent(executionId)}`);
      setAnalysis(latest ?? null);
      setNow(Date.now());
    } catch {
      setAnalysis((current) => current ?? null);
    }
  }, [executionId]);
  useEffect(() => { void load(); }, [load]);

  // Just finished: the analyst may be about to start.
  const recent = analysis === null && Boolean(status?.ready) && now - Date.parse(finishedAt ?? "") < 60_000;
  usePolling(load, analysis?.status === "RUNNING" || recent);

  async function analyze() {
    setError(null);
    try {
      setAnalysis(await api<AiAnalysis<TriageResult>>("/api/ai/analyses", { method: "POST", body: JSON.stringify({ kind: "execution", executionId }) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The analysis could not start.");
    }
  }

  if (analysis === undefined || !status) return null;

  if (analysis?.status === "COMPLETED") {
    return (
      <section className="animate-fade-in mb-5" aria-label="Analysis of the failure">
        {error && <Alert className="mb-3">{error}</Alert>}
        <TriageResultView analysis={analysis} now={now} actions={<span className="flex flex-wrap justify-end gap-1"><PdfButton key={analysis.id} quiet subject={{ kind: "triage", analysis }} />{status.ready && <button type="button" onClick={() => void analyze()} className="qn-btn qn-btn-ghost qn-btn-sm"><RefreshCw size={13} />Analyze again</button>}</span>} />
      </section>
    );
  }

  if (analysis?.status === "RUNNING") return <div className="mb-5"><Investigation analysis={analysis} /></div>;

  return (
    <section className="panel animate-fade-in mb-5 rounded-panel px-4 py-3.5" aria-label="Analysis of the failure" aria-live="polite">
      {(error ?? analysis?.error) && <Alert className="mb-3">{error ?? analysis?.error}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Sparkles size={17} className="shrink-0 text-[var(--accent-strong)]" />
          <p className="min-w-0 flex-1 basis-60 text-[13.5px]">{status.ready ? "The analyst can find the cause of this failure and how to fix it." : "The analyst can explain this failure when Qualnexa has an AI with its key."}</p>
          {status.ready ? <button type="button" onClick={() => void analyze()} className="qn-btn qn-btn-primary">{analysis ? "Try again" : "Find the cause"}</button>
            : <a href={formatRoute({ view: "AI" })} className="qn-btn qn-btn-secondary">Set up the AI</a>}
        </div>
    </section>
  );
}
