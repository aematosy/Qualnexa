import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  ArrowUpRight,
  Bot,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from "lucide-react";

import type {
  AiAnalysis,
  AiStatus,
  TriageResult,
} from "../../types/ai";

import type {
  ExecutionListPage,
  ExecutionSummary,
} from "../../types/execution-job";

import {
  JobStatusPill,
} from "../JobStatusPill";

import {
  describeRun,
} from "../../lib/execution-format";

import {
  formatRelativeTime,
} from "../../lib/analytics-format";

import {
  recall,
  remember,
} from "../../lib/remembered";

import {
  postJson,
  usePolling,
  VERDICTS,
} from "./ai-ui";

import {
  Investigation,
} from "./Investigation";

import {
  PdfButton,
} from "./PdfButton";

import {
  TriageResultView,
} from "./TriageResult";

export function TriagePanel({ status, focusExecutionId, onOpenReport }: { status: AiStatus; focusExecutionId?: string | undefined; onOpenReport: (executionId: string) => void }) {
  const [executions, setExecutions] = useState<ExecutionSummary[] | null>(null);
  const [analyses, setAnalyses] = useState<Record<string, AiAnalysis<TriageResult>>>({});
  const [selectedId, setSelectedId] = useState<string | null>(() => focusExecutionId ?? recall<string | null>("ai.triage.run", null));
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const loadAnalyses = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const response = await fetch(`/api/ai/analyses/latest?kind=execution&subjects=${encodeURIComponent(ids.join(","))}`);
    if (!response.ok) return;
    const latest = (await response.json()) as AiAnalysis<TriageResult>[];
    setAnalyses((current) => ({ ...current, ...Object.fromEntries(latest.map((analysis) => [analysis.subject, analysis])) }));
    setNow(Date.now());
  }, []);

  const loadExecutions = useCallback(async () => {
    const response = await fetch("/api/executions?status=FAILED&status=ERROR&status=TIMEOUT&limit=40");
    if (!response.ok) return;
    const page = (await response.json()) as ExecutionListPage;
    setExecutions(page.items);
    // The remembered run may no longer be in the list.
    setSelectedId((current) => (current && (current === focusExecutionId || page.items.some((item) => item.id === current)) ? current : page.items[0]?.id ?? null));
    await loadAnalyses(page.items.map((item) => item.id));
  }, [loadAnalyses, focusExecutionId]);

  useEffect(() => {
    if (selectedId) remember("ai.triage.run", selectedId);
  }, [selectedId]);

  useEffect(() => {
    void loadExecutions();
  }, [loadExecutions]);

  useEffect(() => {
    if (focusExecutionId) setSelectedId(focusExecutionId);
  }, [focusExecutionId]);

  const runningIds = useMemo(() => Object.values(analyses).filter((analysis) => analysis.status === "RUNNING").map((analysis) => analysis.subject), [analyses]);
  const pollRunning = useCallback(() => void loadAnalyses(runningIds), [loadAnalyses, runningIds]);
  usePolling(pollRunning, runningIds.length > 0);

  const selected = executions?.find((execution) => execution.id === selectedId);
  const analysis = selectedId ? analyses[selectedId] : undefined;

  async function analyze(executionId: string) {
    setError(null);
    try {
      const record = await postJson<AiAnalysis<TriageResult>>("/api/ai/analyses", { kind: "execution", executionId });
      setAnalyses((current) => ({ ...current, [executionId]: record }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start the analysis.");
    }
  }

  if (!executions) return <div className="qn-skeleton h-40 rounded-panel" />;

  if (executions.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-panel border border-dashed border-[var(--hairline-strong)] p-6 text-[13px] text-[var(--text-quaternary)]">
        <CheckCircle2 size={18} className="text-[var(--status-passed)]" />
        No failed, error or timed-out executions to triage.
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="panel max-h-[300px] self-start overflow-y-auto rounded-panel p-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-32px)]">
        <div className="flex items-center justify-between px-2 pb-2 pt-1 text-[13px] font-semibold">
          Failed runs
          <button type="button" onClick={() => void loadExecutions()} className="rounded-control p-1 hover:bg-[var(--fill-tertiary)]" aria-label="Refresh"><RefreshCw size={13} /></button>
        </div>
        <ul className="space-y-1">
          {executions.map((execution) => {
            const item = analyses[execution.id];
            const verdicts = item?.status === "COMPLETED" ? [...new Set((item.result as TriageResult).findings.map((finding) => finding.verdict))] : [];
            const active = execution.id === selectedId;

            return (
              <li key={execution.id}>
                <button type="button" onClick={() => setSelectedId(execution.id)} className={`w-full rounded-control px-3 py-2.5 text-left transition ${active ? "bg-[var(--accent-soft-surface)] ring-1 ring-[var(--accent-soft-border)]" : "hover:bg-[var(--fill-quaternary)]"}`}>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{execution.projectName}</span>
                    <JobStatusPill status={execution.status} />
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-[var(--text-tertiary)]">
                    {describeRun(execution)} · {execution.result ? `${execution.result.failed} failed` : "no results"} · {formatRelativeTime(execution.createdAt, now)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {item?.status === "RUNNING" && <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-strong)]"><Bot size={11} />Analyzing…</span>}
                    {item?.status === "FAILED" && <span className="text-[12px] font-semibold text-[var(--badge-red-text)]">Analysis failed</span>}
                    {verdicts.map((verdict) => (
                      <span key={verdict} className="inline-flex items-center gap-1 text-[12px] text-[var(--text-tertiary)]"><span className="h-1.5 w-1.5 rounded-full" style={{ background: VERDICTS[verdict].dot }} />{VERDICTS[verdict].label}</span>
                    ))}
                    {!item && <span className="text-[12px] text-[var(--text-quaternary)]">Not analyzed</span>}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className="min-w-0 space-y-4">
        {selected && (
          <div className="flex flex-wrap items-center gap-2.5 pb-1">
            <div className="min-w-0 flex-1 basis-72">
              <div className="flex items-center gap-2">
                <span className="text-[18px] font-semibold tracking-tight">{selected.projectName}</span>
                <JobStatusPill status={selected.status} />
              </div>
              <div className="mt-0.5 text-[13px] text-[var(--text-tertiary)]">
                {selected.frameworks.join(", ")} · {describeRun(selected)}{selected.environment ? ` · ${selected.environment}` : ""} · #{selected.id.slice(0, 8)}
              </div>
              {selected.error && <div className="mt-1 truncate text-[11.5px] text-[var(--badge-red-text)]" title={selected.error}>{selected.error}</div>}
            </div>
            {analysis?.status === "COMPLETED" && <PdfButton key={analysis.id} subject={{ kind: "triage", analysis }} />}
            <button type="button" onClick={() => onOpenReport(selected.id)} className="qn-btn qn-btn-secondary">
              Open report <ArrowUpRight size={13} />
            </button>
            <button
              type="button"
              disabled={!status.ready || analysis?.status === "RUNNING"}
              onClick={() => void analyze(selected.id)}
              className={`qn-btn ${analysis ? "qn-btn-secondary" : "qn-btn-primary"}`}
            >
              <Sparkles size={13} />
              {analysis?.status === "RUNNING" ? "Analyzing" : analysis ? "Analyze again" : "Find the cause"}
            </button>
          </div>
        )}

        {error && <div className="flex items-center gap-2 rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{error}</div>}

        {analysis?.status === "RUNNING" && <Investigation key={analysis.id} analysis={analysis} />}
        {analysis?.status === "FAILED" && <div className="flex items-center gap-2 rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{analysis.error}</div>}
        {analysis?.status === "COMPLETED" && <TriageResultView key={analysis.id} analysis={analysis} now={now} />}
        {!analysis && selected && (
          <p className="qa-card p-5 text-[13.5px] leading-6 text-[var(--text-secondary)]">The analyst has not looked at this run yet. It reads the errors, the code of the tests, their history and the log, and tells you why it failed and how to fix it.</p>
        )}
      </section>
    </div>
  );
}
