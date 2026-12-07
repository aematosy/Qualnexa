import {
  useEffect,
  useState,
} from "react";

import {
  ArrowUpRight,
  GitBranch,
  History,
  Layers,
  Loader2,
  TriangleAlert,
  Webhook,
  X,
} from "lucide-react";

import type {
  Breakdown,
  TestHistory,
  TestHistoryTarget,
  TestStatus,
} from "../../types/comparison";

import {
  dimensionLabel,
} from "../../lib/test-key";

import {
  RateMeter,
} from "../dashboard/charts";

const PERIODS = [7, 30, 90];

const STATUS: Record<TestStatus, { label: string; color: string }> = {
  PASSED: { label: "Passed", color: "var(--status-passed)" },
  FAILED: { label: "Failed", color: "var(--status-failed)" },
  FLAKY: { label: "Flaky (passed on retry)", color: "var(--status-error)" },
  SKIPPED: { label: "Skipped", color: "var(--status-cancelled)" },
};

function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  return ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function when(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function Kpi({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: string }) {
  return (
    <div className="rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-3">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-quaternary)]">{label}</div>
      <div className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight" style={tone ? { color: tone } : undefined}>{value}</div>
      {detail && <div className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">{detail}</div>}
    </div>
  );
}

function BreakdownList({ title, icon, rows, dimension }: { title: string; icon: React.ReactNode; rows: Breakdown[]; dimension: "environment" | "branch" }) {
  return (
    <div className="rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)] p-3.5">
      <div className="mb-2.5 flex items-center gap-1.5 text-[12px] font-semibold">{icon}{title}</div>
      {rows.length === 0 ? <div className="text-[12px] text-[var(--text-quaternary)]">No runs.</div> : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.value} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2.5 text-[12px]">
              <span className="truncate" title={dimensionLabel(row.value, dimension)}>{dimensionLabel(row.value, dimension)}</span>
              <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">{row.runs} run{row.runs === 1 ? "" : "s"}</span>
              <span className="flex items-center gap-2"><RateMeter rate={row.passRate} width={56} /><span className="w-9 text-right font-semibold tabular-nums">{percent(row.passRate)}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Slide-over with the history of one test across local and CI runs:
 * stability KPIs, an outcome strip, breakdown by environment and branch,
 * grouped failures and every run, each linking to its report.
 */
export function TestHistoryPanel({ target, onClose, onOpenReport }: { target: TestHistoryTarget; onClose: () => void; onOpenReport: (executionId: string) => void }) {
  const [days, setDays] = useState(30);
  const [history, setHistory] = useState<TestHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setError(null);
    const query = new URLSearchParams({ projectId: target.projectId, testKey: target.testKey, days: String(days) });
    void fetch(`/api/analytics/test-history?${query.toString()}`, { credentials: "include" })
      .then(async (response) => {
        const body = (await response.json()) as TestHistory & { message?: string };
        if (!response.ok) throw new Error(body.message ?? "Unable to load the history.");
        if (!cancelled) setHistory(body);
      })
      .catch((cause: Error) => { if (!cancelled) setError(cause.message); });
    return () => { cancelled = true; };
  }, [target.projectId, target.testKey, days]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stats = history?.stats;
  const oldestFirst = [...(history?.entries ?? [])].reverse();
  const streak = stats?.streak;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[var(--overlay-backdrop)] backdrop-blur-sm" onClick={onClose}>
      <aside role="dialog" aria-label={`History of ${target.name}`} className="flex h-full w-full max-w-[720px] flex-col overflow-hidden border-l border-[var(--hairline-strong)] bg-[var(--surface-elevated,var(--surface))] shadow-[0_0_48px_rgba(0,0,0,0.25)]" onClick={(event) => event.stopPropagation()}>
        <header className="flex items-start gap-3 border-b border-[var(--hairline)] px-6 py-4">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]"><History size={17} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--text-quaternary)]">Test history{history?.projectName ? ` · ${history.projectName}` : ""}</div>
            <h2 className="truncate text-[17px] font-semibold tracking-tight" title={target.name}>{history?.test?.name ?? target.name}</h2>
            <div className="truncate text-[12px] text-[var(--text-tertiary)]">{history?.test?.suite}{history?.test?.catalogTestId ? ` · ${history.test.catalogTestId}` : ""}</div>
          </div>
          <div className="flex rounded-[10px] border border-[var(--hairline)] p-0.5">
            {PERIODS.map((period) => (
              <button key={period} type="button" onClick={() => setDays(period)} className={`rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold ${days === period ? "bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]" : "text-[var(--text-tertiary)]"}`}>{period}d</button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-[var(--text-tertiary)] hover:bg-[var(--fill-quaternary)]"><X size={17} /></button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && <div className="flex items-center gap-2 rounded-[12px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-3 py-2.5 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{error}</div>}
          {!history && !error && <div className="flex items-center gap-2 py-10 text-[13px] text-[var(--text-quaternary)]"><Loader2 size={15} className="animate-spin" />Loading history…</div>}

          {history && stats && history.entries.length === 0 && (
            <div className="rounded-[14px] border border-dashed border-[var(--hairline-strong)] px-4 py-10 text-center text-[13px] text-[var(--text-tertiary)]">This test has no finished runs in the last {days} days.</div>
          )}

          {history && stats && history.entries.length > 0 && (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Kpi label="Pass rate" value={percent(stats.passRate)} detail={`${stats.runs} runs · ${stats.failed} failed`} />
                <Kpi label="Flip rate" value={percent(stats.flipRate)} detail={stats.flakyMarks > 0 ? `${stats.flakyMarks} flaky mark${stats.flakyMarks === 1 ? "" : "s"}` : "Result changes between runs"} />
                <Kpi label="Current streak" value={streak ? `${streak.count} ${streak.outcome === "FAIL" ? "fail" : streak.outcome === "PASS" ? "pass" : "skip"}${streak.count === 1 ? "" : streak.outcome === "PASS" ? "es" : "s"}` : "—"} tone={streak?.outcome === "FAIL" ? "var(--status-failed)" : streak?.outcome === "PASS" ? "var(--status-passed)" : undefined} detail={streak?.outcome === "FAIL" && stats.lastPassedAt ? `last passed ${when(stats.lastPassedAt)}` : undefined} />
                <Kpi label="Duration" value={duration(stats.avgDurationMs)} detail={`p95 ${duration(stats.p95DurationMs)}`} />
              </div>

              <div className="rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)] p-3.5">
                <div className="mb-2 flex items-center justify-between text-[12px]">
                  <span className="font-semibold">Outcomes, oldest → newest</span>
                  <span className="flex flex-wrap gap-3 text-[11px] text-[var(--text-tertiary)]">
                    {(["PASSED", "FAILED", "FLAKY", "SKIPPED"] as TestStatus[]).map((status) => (
                      <span key={status} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px]" style={{ background: STATUS[status].color }} />{STATUS[status].label.split(" ")[0]}</span>
                    ))}
                  </span>
                </div>
                <div className="flex flex-wrap gap-[3px]">
                  {oldestFirst.map((entry) => (
                    <button
                      key={entry.executionId}
                      type="button"
                      onClick={() => onOpenReport(entry.executionId)}
                      title={`${when(entry.at)} · ${STATUS[entry.status].label}${entry.environment ? ` · ${entry.environment}` : ""}${entry.branch ? ` · ${entry.branch}` : ""}`}
                      className="h-6 w-3 rounded-[3px] transition hover:scale-y-110 hover:opacity-80"
                      style={{ background: STATUS[entry.status].color }}
                    />
                  ))}
                </div>
                <div className="mt-2 flex justify-between text-[10.5px] text-[var(--text-quaternary)]"><span>First seen {when(stats.firstSeenAt)}</span><span>{stats.lastFailedAt ? `Last failure ${when(stats.lastFailedAt)}` : "Never failed in this period"}</span></div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <BreakdownList title="By environment" icon={<Layers size={13} />} rows={history.byEnvironment} dimension="environment" />
                <BreakdownList title="By branch" icon={<GitBranch size={13} />} rows={history.byBranch} dimension="branch" />
              </div>

              {history.failureGroups.length > 0 && (
                <div className="rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)] p-3.5">
                  <div className="mb-2 text-[12px] font-semibold">Failures, grouped by message</div>
                  <ul className="space-y-2">
                    {history.failureGroups.map((group) => (
                      <li key={group.signature} className="flex items-start gap-2.5 text-[12px]">
                        <span className="mt-0.5 rounded-full bg-[var(--danger-soft-surface)] px-2 py-px text-[10.5px] font-semibold tabular-nums text-[var(--badge-red-text)]">×{group.count}</span>
                        <span className="min-w-0 flex-1 break-words font-mono text-[11.5px] text-[var(--text-secondary)]">{group.message}</span>
                        <button type="button" onClick={() => onOpenReport(group.lastExecutionId)} className="shrink-0 text-[11px] font-semibold text-[var(--accent-strong)]">Last</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-[14px] border border-[var(--hairline)] bg-[var(--surface)]">
                <div className="border-b border-[var(--hairline)] px-3.5 py-2.5 text-[12px] font-semibold">Runs</div>
                <ul className="divide-y divide-[var(--hairline)]">
                  {history.entries.map((entry) => (
                    <li key={entry.executionId}>
                      <button type="button" onClick={() => onOpenReport(entry.executionId)} className="group grid w-full grid-cols-[10px_minmax(0,1fr)_auto] items-start gap-3 px-3.5 py-2.5 text-left transition hover:bg-[var(--fill-quinary)]">
                        <span className="mt-1.5 h-2.5 w-2.5 rounded-full" style={{ background: STATUS[entry.status].color }} aria-label={STATUS[entry.status].label} />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5 text-[12px]">
                            <span className="font-semibold">{STATUS[entry.status].label}</span>
                            <span className="text-[var(--text-tertiary)]">{when(entry.at)}</span>
                            {entry.trigger === "CI" ? <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft-surface)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--accent-strong)]"><Webhook size={10} />{entry.ciProvider ?? "CI"}</span> : <span className="rounded-full bg-[var(--fill-tertiary)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-secondary)]">{entry.trigger.toLowerCase()}</span>}
                            {entry.branch && <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-[var(--text-secondary)]"><GitBranch size={10} />{entry.branch}</span>}
                            {entry.environment && <span className="rounded-full border border-[var(--hairline-strong)] px-1.5 py-px text-[10.5px]">{entry.environment}</span>}
                          </span>
                          {entry.message && <span className="mt-0.5 block truncate font-mono text-[11px] text-[var(--badge-red-text)]" title={entry.message}>{entry.message}</span>}
                        </span>
                        <span className="flex items-center gap-1 text-[11.5px] tabular-nums text-[var(--text-tertiary)]">{duration(entry.durationMs)}<ArrowUpRight size={12} className="opacity-0 transition group-hover:opacity-100" /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
