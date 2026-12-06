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
  ListChecks,
  RefreshCw,
  Sparkles,
  TriangleAlert,
  Wrench,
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
  describeSelection,
} from "../../lib/execution-format";

import {
  displayTestName,
  formatRelativeTime,
} from "../../lib/analytics-format";

import {
  ConfidenceMeter,
  formatTokens,
  LevelPill,
  postJson,
  Thinking,
  usePolling,
  VERDICTS,
  VerdictBadge,
} from "./ai-ui";

const OWNER_LABEL: Record<TriageResult["findings"][number]["owner"], string> = {
  DEVELOPMENT: "Development",
  QA: "QA",
  DEVOPS: "DevOps",
  DATA: "Data",
};

function TriageResultView({ analysis, now }: { analysis: AiAnalysis<TriageResult>; now: number }) {
  const result = analysis.result as TriageResult;

  return (
    <div className="space-y-4">
      <div className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-strong)]"><Sparkles size={14} />AI summary</span>
          <LevelPill level={result.risk} prefix="Risk" />
          <span className="ml-auto text-[11px] text-[var(--text-quaternary)]">{analysis.model} · {formatRelativeTime(analysis.finishedAt, now)} · {formatTokens(analysis.usage)}</span>
        </div>
        <p className="text-[13.5px] leading-6 text-[var(--text-primary)]">{result.summary}</p>
      </div>

      <div className="space-y-3">
        {result.findings.map((finding, index) => (
          <article key={`${finding.test}-${index}`} className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4 shadow-[0_6px_18px_rgba(0,0,0,0.04)]" style={{ borderLeft: `3px solid ${VERDICTS[finding.verdict]?.dot ?? "var(--hairline)"}` }}>
            <header className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={finding.verdict} />
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold" title={finding.test}>{displayTestName(finding.test)}</span>
              <ConfidenceMeter value={finding.confidence} />
            </header>
            {finding.catalogTestId && <div className="mt-1 font-mono text-[10.5px] text-[var(--text-quaternary)]">{finding.catalogTestId}</div>}

            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <div>
                <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-quaternary)]">Root cause</div>
                <p className="text-[12.5px] leading-5 text-[var(--text-secondary)]">{finding.rootCause}</p>
                {finding.evidence.length > 0 && (
                  <>
                    <div className="mb-1 mt-3 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-quaternary)]">Evidence</div>
                    <ul className="space-y-1">
                      {finding.evidence.map((item, itemIndex) => (
                        <li key={itemIndex} className="flex gap-2 text-[12px] text-[var(--text-tertiary)]"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--text-quinary)]" /><span className="font-mono text-[11.5px]">{item}</span></li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              <div className="rounded-[14px] border border-[var(--success-soft-border)] bg-[var(--success-soft-surface)]/60 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--badge-green-text)]"><Wrench size={12} />Suggested fix</span>
                  <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-tertiary)]">Owner: {OWNER_LABEL[finding.owner] ?? finding.owner}</span>
                </div>
                <p className="text-[12.5px] leading-5 text-[var(--text-primary)]">{finding.suggestedFix}</p>
              </div>
            </div>
          </article>
        ))}
      </div>

      {result.nextSteps.length > 0 && (
        <div className="rounded-[18px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
          <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"><ListChecks size={14} className="text-[var(--accent-strong)]" />Next steps</div>
          <ol className="list-decimal space-y-1 pl-5 text-[12.5px] text-[var(--text-secondary)]">
            {result.nextSteps.map((step, index) => <li key={index}>{step}</li>)}
          </ol>
        </div>
      )}
    </div>
  );
}

export function TriagePanel({ status, focusExecutionId, onOpenReport }: { status: AiStatus; focusExecutionId?: string | null; onOpenReport: (executionId: string) => void }) {
  const [executions, setExecutions] = useState<ExecutionSummary[]>([]);
  const [analyses, setAnalyses] = useState<Record<string, AiAnalysis<TriageResult>>>({});
  const [selectedId, setSelectedId] = useState<string | null>(focusExecutionId ?? null);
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
    setSelectedId((current) => current ?? page.items[0]?.id ?? null);
    await loadAnalyses(page.items.map((item) => item.id));
  }, [loadAnalyses]);

  useEffect(() => {
    void loadExecutions();
  }, [loadExecutions]);

  useEffect(() => {
    if (focusExecutionId) setSelectedId(focusExecutionId);
  }, [focusExecutionId]);

  const runningIds = useMemo(() => Object.values(analyses).filter((analysis) => analysis.status === "RUNNING").map((analysis) => analysis.subject), [analyses]);
  const pollRunning = useCallback(() => void loadAnalyses(runningIds), [loadAnalyses, runningIds]);
  usePolling(pollRunning, runningIds.length > 0);

  const selected = executions.find((execution) => execution.id === selectedId);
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

  if (executions.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-[18px] border border-dashed border-[var(--hairline-strong)] p-6 text-[13px] text-[var(--text-quaternary)]">
        <CheckCircle2 size={18} className="text-[var(--status-passed)]" />
        No failed, error or timed-out executions to triage.
      </div>
    );
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="glass-panel max-h-[760px] overflow-y-auto rounded-[20px] border border-[var(--hairline)] p-2">
        <div className="flex items-center justify-between px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
          Needs triage
          <button type="button" onClick={() => void loadExecutions()} className="rounded-full p-1 hover:bg-[var(--fill-tertiary)]" aria-label="Refresh"><RefreshCw size={13} /></button>
        </div>
        <ul className="space-y-1">
          {executions.map((execution) => {
            const item = analyses[execution.id];
            const verdicts = item?.status === "COMPLETED" ? [...new Set((item.result as TriageResult).findings.map((finding) => finding.verdict))] : [];
            const active = execution.id === selectedId;

            return (
              <li key={execution.id}>
                <button type="button" onClick={() => setSelectedId(execution.id)} className={`w-full rounded-[14px] px-3 py-2.5 text-left transition ${active ? "bg-[var(--accent-soft-surface)] ring-1 ring-[var(--accent-soft-border)]" : "hover:bg-[var(--fill-quaternary)]"}`}>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{execution.projectName}</span>
                    <JobStatusPill status={execution.status} />
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)]">
                    {describeSelection(execution.selection)} · {execution.result ? `${execution.result.failed} failed` : "no results"} · {formatRelativeTime(execution.createdAt, now)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {item?.status === "RUNNING" && <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--accent-strong)]"><Bot size={11} />Analyzing…</span>}
                    {item?.status === "FAILED" && <span className="text-[10.5px] font-semibold text-[var(--badge-red-text)]">Analysis failed</span>}
                    {verdicts.map((verdict) => (
                      <span key={verdict} className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-tertiary)]"><span className="h-1.5 w-1.5 rounded-full" style={{ background: VERDICTS[verdict].dot }} />{VERDICTS[verdict].label}</span>
                    ))}
                    {!item && <span className="text-[10.5px] text-[var(--text-quaternary)]">Not analyzed</span>}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className="min-w-0 space-y-4">
        {selected && (
          <div className="glass-panel flex flex-wrap items-center gap-3 rounded-[20px] border border-[var(--hairline)] p-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold tracking-tight">{selected.projectName}</span>
                <JobStatusPill status={selected.status} />
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--text-tertiary)]">
                {selected.frameworks.join(", ")} · {describeSelection(selected.selection)}{selected.environment ? ` · ${selected.environment}` : ""} · #{selected.id.slice(0, 8)}
              </div>
              {selected.error && <div className="mt-1 truncate text-[11.5px] text-[var(--badge-red-text)]" title={selected.error}>{selected.error}</div>}
            </div>
            <button type="button" onClick={() => onOpenReport(selected.id)} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline-strong)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)]">
              Open report <ArrowUpRight size={13} />
            </button>
            <button
              type="button"
              disabled={!status.ready || analysis?.status === "RUNNING"}
              onClick={() => void analyze(selected.id)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-strong)] px-4 py-1.5 text-[12px] font-semibold text-white shadow-[0_2px_8px_rgba(10,132,255,0.25)] transition hover:bg-[var(--accent-strong-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles size={13} />
              {analysis ? "Re-analyze" : "Analyze with AI"}
            </button>
          </div>
        )}

        {error && <div className="flex items-center gap-2 rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{error}</div>}

        {analysis?.status === "RUNNING" && <Thinking label="The triage agent is reading the failures, the tests' source code, their history and the execution log…" since={analysis.createdAt} />}
        {analysis?.status === "FAILED" && <div className="flex items-center gap-2 rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{analysis.error}</div>}
        {analysis?.status === "COMPLETED" && <TriageResultView analysis={analysis} now={now} />}
        {!analysis && selected && (
          <div className="rounded-[18px] border border-dashed border-[var(--hairline-strong)] p-6 text-[12.5px] leading-6 text-[var(--text-tertiary)]">
            <div className="mb-1 text-[14px] font-semibold text-[var(--text-primary)]">AI triage</div>
            The agent classifies each failure (product bug, test bug, environment, data, flaky or infrastructure), explains the root cause with evidence and proposes a fix, using the failure details, the test's source, its history and the log.
          </div>
        )}
      </section>
    </div>
  );
}
