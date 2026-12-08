import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  ArrowRight,
  ArrowRightLeft,
  GitBranch,
  GitCompareArrows,
  History,
  Layers,
  Loader2,
  TriangleAlert,
} from "lucide-react";

import type {
  ProjectManifest,
} from "../../types/api-project";

import type {
  ComparedTest,
  ComparisonDimension,
  ComparisonOverview,
  DimensionValue,
  SideKpis,
  TestHistoryTarget,
  TestSide,
  Verdict,
} from "../../types/comparison";

import {
  dimensionLabel,
} from "../../lib/test-key";

import {
  RateMeter,
} from "../dashboard/charts";

import {
  JobStatusPill,
} from "../JobStatusPill";

const PERIODS = [7, 14, 30, 60];

const VERDICTS: Record<Verdict, { label: string; help: string; tone: string; dot: string }> = {
  REGRESSION: { label: "Regression", help: "Passes in A, fails in B", tone: "text-[var(--badge-red-text)] bg-[var(--danger-soft-surface)] border-[var(--danger-soft-border)]", dot: "var(--status-failed)" },
  FAILING_BOTH: { label: "Fails in both", help: "Last run failed on both sides", tone: "text-[var(--badge-red-text)] bg-[var(--danger-soft-surface)] border-[var(--danger-soft-border)]", dot: "var(--status-failed)" },
  UNSTABLE: { label: "Unstable", help: "Passed and failed on one side", tone: "text-[var(--badge-orange-text)] bg-[var(--warning-soft-surface)] border-[var(--warning-soft-border)]", dot: "var(--status-error)" },
  SLOWER: { label: "Slower", help: "Median ≥1.5× and ≥500 ms slower in B", tone: "text-[var(--badge-orange-text)] bg-[var(--warning-soft-surface)] border-[var(--warning-soft-border)]", dot: "var(--status-error)" },
  ONLY_B: { label: "Only in B", help: "Not run in A", tone: "text-[var(--accent-strong)] bg-[var(--accent-soft-surface)] border-[var(--accent-soft-border)]", dot: "var(--accent-strong)" },
  IMPROVED: { label: "Improved", help: "Fails in A, passes in B", tone: "text-[var(--badge-green-text)] bg-[var(--success-soft-surface)] border-[var(--status-passed)]/25", dot: "var(--status-passed)" },
  ONLY_A: { label: "Only in A", help: "Not run in B", tone: "text-[var(--text-secondary)] bg-[var(--fill-tertiary)] border-[var(--hairline-strong)]", dot: "var(--text-tertiary)" },
  UNCHANGED: { label: "Unchanged", help: "Same result on both sides", tone: "text-[var(--text-tertiary)] bg-[var(--fill-quaternary)] border-[var(--hairline-strong)]", dot: "var(--text-quaternary)" },
};

const ORDER: Verdict[] = ["REGRESSION", "FAILING_BOTH", "UNSTABLE", "SLOWER", "ONLY_B", "IMPROVED", "ONLY_A", "UNCHANGED"];

const TEST_COLORS: Record<string, string> = { PASSED: "var(--status-passed)", FLAKY: "var(--status-error)", FAILED: "var(--status-failed)", SKIPPED: "var(--status-cancelled)" };

function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`;
}

function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  return ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function ago(value?: string): string {
  if (!value) return "—";
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60_000);
  return minutes < 60 ? `${Math.max(1, minutes)} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} d ago`;
}

/** Daily pass rate as small columns (height = pass rate, empty days dotted). */
function DailyBars({ daily }: { daily: DimensionValue["daily"] }) {
  return (
    <span className="inline-flex h-7 items-end gap-[2px]" aria-label="Daily pass rate">
      {daily.map((day) => (
        <span
          key={day.date}
          title={`${day.date}: ${day.executions} run${day.executions === 1 ? "" : "s"}${day.passRate === null ? "" : `, ${Math.round(day.passRate * 100)}% passed`}`}
          className="w-[5px] rounded-[2px]"
          style={day.passRate === null
            ? { height: 3, background: "var(--fill-tertiary)" }
            : { height: `${Math.max(12, day.passRate * 100)}%`, background: day.passRate >= 0.9 ? "var(--status-passed)" : day.passRate >= 0.7 ? "var(--status-error)" : "var(--status-failed)" }}
        />
      ))}
    </span>
  );
}

function SideCard({ label, kpis, dimension, accent, onOpenReport }: { label: string; kpis: SideKpis; dimension: ComparisonDimension; accent: string; onOpenReport: (id: string) => void }) {
  return (
    <div className="rounded-[16px] border border-[var(--hairline)] bg-[var(--surface)] p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[11px] font-bold text-white" style={{ background: accent }}>{label}</span>
        <span className="truncate text-[14px] font-semibold">{dimensionLabel(kpis.value, dimension)}</span>
        {kpis.lastExecutionId && <button type="button" onClick={() => onOpenReport(kpis.lastExecutionId as string)} className="ml-auto text-[11px] font-semibold text-[var(--accent-strong)]">Last run ↗</button>}
      </div>
      <div className="grid grid-cols-4 gap-2 text-[11px] text-[var(--text-tertiary)]">
        <div><div className="text-[18px] font-semibold tabular-nums text-[var(--text-primary)]">{percent(kpis.passRate)}</div>pass rate</div>
        <div><div className="text-[18px] font-semibold tabular-nums text-[var(--text-primary)]">{kpis.executions}</div>runs</div>
        <div><div className="text-[18px] font-semibold tabular-nums text-[var(--text-primary)]">{kpis.tests}</div>tests</div>
        <div><div className="text-[18px] font-semibold tabular-nums text-[var(--text-primary)]">{duration(kpis.avgDurationMs)}</div>avg run</div>
      </div>
    </div>
  );
}

function SideCell({ side }: { side?: TestSide }) {
  if (!side) return <span className="text-[11.5px] text-[var(--text-quaternary)]">not run</span>;
  return (
    <span className="block min-w-0">
      <span className="flex items-center gap-1.5 text-[12px]">
        <span className="h-2 w-2 rounded-full" style={{ background: TEST_COLORS[side.lastStatus] }} />
        <span className="font-semibold">{side.lastStatus === "FLAKY" ? "Flaky" : side.lastStatus.charAt(0) + side.lastStatus.slice(1).toLowerCase()}</span>
        <span className="tabular-nums text-[var(--text-tertiary)]">{percent(side.passRate)} · {side.runs}×</span>
        <span className="tabular-nums text-[var(--text-tertiary)]">{duration(side.medianDurationMs)}</span>
      </span>
      {side.lastStatus === "FAILED" && side.lastFailureMessage && <span className="mt-0.5 block truncate font-mono text-[10.5px] text-[var(--badge-red-text)]" title={side.lastFailureMessage}>{side.lastFailureMessage}</span>}
    </span>
  );
}

/**
 * Compare: quality per environment or branch and the difference between
 * two of them, with a verdict per test and access to its history.
 */
export function CompareView({ projects, onOpenReport, onOpenTestHistory }: { projects: ProjectManifest[]; onOpenReport: (executionId: string) => void; onOpenTestHistory: (target: TestHistoryTarget) => void }) {
  const [dimension, setDimension] = useState<ComparisonDimension>("environment");
  const [projectId, setProjectId] = useState("");
  const [days, setDays] = useState(14);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [filter, setFilter] = useState<Verdict | null>(null);
  const [data, setData] = useState<ComparisonOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setA("");
    setB("");
    setFilter(null);
  }, [dimension, projectId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const query = new URLSearchParams({ dimension, days: String(days), tzOffsetMinutes: String(new Date().getTimezoneOffset()) });
    if (projectId) query.set("projectId", projectId);
    if (a && b && a !== b) { query.set("a", a); query.set("b", b); }
    if (showUnchanged) query.set("includeUnchanged", "true");

    void fetch(`/api/analytics/comparison?${query.toString()}`, { credentials: "include" })
      .then(async (response) => {
        const body = (await response.json()) as ComparisonOverview & { message?: string };
        if (!response.ok) throw new Error(body.message ?? "Unable to load the comparison.");
        if (cancelled) return;
        setData(body);
        // First load of a dimension: compare the two most active values.
        if (!a && !b && body.values.length >= 2) {
          setA(body.values[0]?.value ?? "");
          setB(body.values[1]?.value ?? "");
        }
      })
      .catch((cause: Error) => { if (!cancelled) setError(cause.message); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [dimension, projectId, days, a, b, showUnchanged]);

  const comparison = data?.comparison;
  const tests = useMemo(() => (comparison?.tests ?? []).filter((test) => !filter || test.verdict === filter), [comparison, filter]);
  const values = data?.values ?? [];
  const deltaRate = comparison?.delta.passRate ?? null;
  const deltaDuration = comparison?.delta.avgDurationMs ?? null;

  const pick = (value: string) => {
    if (!a || (a && b)) { setA(value); setB(""); return; }
    if (value !== a) setB(value);
  };

  return (
    <>
      <section className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2.5 text-[28px] font-semibold tracking-tight"><GitCompareArrows size={24} className="text-[var(--accent-strong)]" />Compare</h2>
          <p className="mt-1.5 text-[13px] text-[var(--text-tertiary)]">What fails in one environment or branch and not in another, from local and CI runs.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] p-1">
            {([["environment", "Environments", <Layers key="e" size={14} />], ["branch", "Branches", <GitBranch key="b" size={14} />]] as const).map(([id, label, icon]) => (
              <button key={id} type="button" onClick={() => setDimension(id)} className={`inline-flex items-center gap-1.5 rounded-[9px] px-3 py-1.5 text-[12.5px] font-semibold transition ${dimension === id ? "bg-[var(--accent-strong)] text-white" : "text-[var(--text-secondary)] hover:bg-[var(--fill-quinary)]"}`}>{icon}{label}</button>
            ))}
          </div>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)} className="h-9 rounded-[11px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[12.5px]">
            <option value="">All projects</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <div className="flex rounded-[11px] border border-[var(--hairline-strong)] bg-[var(--surface)] p-0.5">
            {PERIODS.map((period) => (
              <button key={period} type="button" onClick={() => setDays(period)} className={`rounded-[9px] px-2.5 py-1.5 text-[12px] font-semibold ${days === period ? "bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]" : "text-[var(--text-tertiary)]"}`}>{period}d</button>
            ))}
          </div>
        </div>
      </section>

      {error && <div className="mb-4 flex items-center gap-2 rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-4 py-3 text-[12.5px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{error}</div>}

      <section className="mb-6 glass-panel overflow-hidden rounded-[22px] border border-[var(--hairline)]">
        <div className="flex items-center justify-between border-b border-[var(--hairline)] px-5 py-3.5">
          <div>
            <h3 className="text-[15px] font-semibold tracking-tight">{dimension === "environment" ? "Environments" : "Branches"}</h3>
            <p className="text-[11.5px] text-[var(--text-quaternary)]">{data ? `${data.period.from} → ${data.period.to}` : ""} · click two rows to compare (A, then B)</p>
          </div>
          {loading && <Loader2 size={15} className="animate-spin text-[var(--text-quaternary)]" />}
        </div>
        {values.length === 0 && !loading ? (
          <div className="px-5 py-10 text-center text-[13px] text-[var(--text-tertiary)]">No finished runs in this period{projectId ? " for this project" : ""}. Runs launched from Qualnexa use their environment; CI publications add branch and environment.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12.5px]">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
                  <th className="px-5 py-2 font-semibold">{dimension === "environment" ? "Environment" : "Branch"}</th>
                  <th className="px-3 py-2 font-semibold">Runs</th>
                  <th className="px-3 py-2 font-semibold">Pass rate</th>
                  <th className="px-3 py-2 font-semibold">Daily</th>
                  <th className="px-3 py-2 font-semibold">Avg run</th>
                  <th className="px-3 py-2 font-semibold">Last run</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {values.map((value) => {
                  const role = value.value === a ? "A" : value.value === b ? "B" : null;
                  return (
                    <tr key={value.value} onClick={() => pick(value.value)} className={`cursor-pointer transition hover:bg-[var(--fill-quinary)] ${role ? "bg-[var(--accent-soft-surface)]/50" : ""}`}>
                      <td className="px-5 py-2.5">
                        <span className="flex items-center gap-2">
                          <span className={`flex h-5 w-5 items-center justify-center rounded-[6px] text-[10px] font-bold ${role ? "text-white" : "border border-[var(--hairline-strong)] text-transparent"}`} style={role ? { background: role === "A" ? "#5e5ce6" : "#0a84ff" } : undefined}>{role ?? "·"}</span>
                          <span className="font-semibold">{dimensionLabel(value.value, dimension)}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">{value.executions}</td>
                      <td className="px-3 py-2.5"><span className="flex items-center gap-2"><RateMeter rate={value.passRate} width={64} /><span className="w-9 font-semibold tabular-nums">{percent(value.passRate)}</span></span></td>
                      <td className="px-3 py-2.5"><DailyBars daily={value.daily} /></td>
                      <td className="px-3 py-2.5 tabular-nums text-[var(--text-secondary)]">{duration(value.avgDurationMs)}</td>
                      <td className="px-3 py-2.5"><span className="flex items-center gap-2"><JobStatusPill status={value.lastStatus} /><button type="button" onClick={(event) => { event.stopPropagation(); onOpenReport(value.lastExecutionId); }} className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--accent-strong)]">{ago(value.lastAt)}</button></span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {values.length >= 2 && (
        <section className="mb-4 flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="font-semibold">Compare</span>
          <select value={a} onChange={(event) => setA(event.target.value)} className="h-9 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3"><option value="">A (baseline)…</option>{values.map((value) => <option key={value.value} value={value.value} disabled={value.value === b}>{dimensionLabel(value.value, dimension)}</option>)}</select>
          <ArrowRight size={15} className="text-[var(--text-quaternary)]" />
          <select value={b} onChange={(event) => setB(event.target.value)} className="h-9 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3"><option value="">B (target)…</option>{values.map((value) => <option key={value.value} value={value.value} disabled={value.value === a}>{dimensionLabel(value.value, dimension)}</option>)}</select>
          <button type="button" disabled={!a || !b} onClick={() => { setA(b); setB(a); }} title="Swap A and B" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 font-semibold disabled:opacity-40"><ArrowRightLeft size={13} />Swap</button>
        </section>
      )}

      {comparison && (
        <>
          <section className="mb-4 grid gap-3 lg:grid-cols-[1fr_auto_1fr]">
            <SideCard label="A" kpis={comparison.a} dimension={dimension} accent="#5e5ce6" onOpenReport={onOpenReport} />
            <div className="flex flex-row items-center justify-center gap-4 rounded-[16px] border border-[var(--hairline)] bg-[var(--surface)] px-5 py-3 lg:flex-col">
              <div className="text-center">
                <div className={`text-[20px] font-semibold tabular-nums ${deltaRate === null ? "" : deltaRate < 0 ? "text-[var(--badge-red-text)]" : deltaRate > 0 ? "text-[var(--badge-green-text)]" : ""}`}>{deltaRate === null ? "—" : `${deltaRate > 0 ? "+" : ""}${Math.round(deltaRate * 100)} pts`}</div>
                <div className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">pass rate B vs A</div>
              </div>
              <div className="text-center">
                <div className={`text-[15px] font-semibold tabular-nums ${deltaDuration !== null && deltaDuration > 0 ? "text-[var(--badge-orange-text)]" : ""}`}>{deltaDuration === null ? "—" : `${deltaDuration > 0 ? "+" : deltaDuration < 0 ? "−" : ""}${duration(Math.abs(deltaDuration))}`}</div>
                <div className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">avg run time</div>
              </div>
            </div>
            <SideCard label="B" kpis={comparison.b} dimension={dimension} accent="#0a84ff" onOpenReport={onOpenReport} />
          </section>

          <section className="glass-panel overflow-hidden rounded-[22px] border border-[var(--hairline)]">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] px-5 py-3.5">
              <h3 className="mr-2 text-[15px] font-semibold tracking-tight">Tests</h3>
              {ORDER.map((verdict) => {
                const count = comparison.counts[verdict];
                if (count === 0) return null;
                const active = filter === verdict;
                return (
                  <button
                    key={verdict}
                    type="button"
                    title={VERDICTS[verdict].help}
                    onClick={() => {
                      if (verdict === "UNCHANGED" && !showUnchanged) setShowUnchanged(true);
                      setFilter(active ? null : verdict);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition ${VERDICTS[verdict].tone} ${active ? "ring-2 ring-[var(--accent-strong)]/40" : filter ? "opacity-50" : ""}`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: VERDICTS[verdict].dot }} />
                    {count} {VERDICTS[verdict].label.toLowerCase()}
                  </button>
                );
              })}
              <label className="ml-auto flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]"><input type="checkbox" checked={showUnchanged} onChange={(event) => setShowUnchanged(event.target.checked)} />Show unchanged</label>
            </div>
            {tests.length === 0 ? (
              <div className="px-5 py-10 text-center text-[13px] text-[var(--text-tertiary)]">{comparison.counts.REGRESSION + comparison.counts.FAILING_BOTH + comparison.counts.UNSTABLE + comparison.counts.SLOWER === 0 ? "No regressions, failures or slowdowns between A and B." : "No tests with this verdict."}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] table-fixed text-left">
                  <colgroup><col className="w-[130px]" /><col /><col className="w-[260px]" /><col className="w-[260px]" /><col className="w-[44px]" /></colgroup>
                  <thead>
                    <tr className="text-[10.5px] uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
                      <th className="px-5 py-2 font-semibold">Verdict</th>
                      <th className="px-3 py-2 font-semibold">Test</th>
                      <th className="px-3 py-2 font-semibold">A · {dimensionLabel(comparison.a.value, dimension)}</th>
                      <th className="px-3 py-2 font-semibold">B · {dimensionLabel(comparison.b.value, dimension)}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hairline)]">
                    {tests.map((test: ComparedTest) => (
                      <tr key={`${test.projectId}|${test.testKey}`} onClick={() => onOpenTestHistory({ projectId: test.projectId, testKey: test.testKey, name: test.name })} className="cursor-pointer align-top transition hover:bg-[var(--fill-quinary)]">
                        <td className="px-5 py-2.5"><span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${VERDICTS[test.verdict].tone}`}><span className="h-1.5 w-1.5 rounded-full" style={{ background: VERDICTS[test.verdict].dot }} />{VERDICTS[test.verdict].label}</span></td>
                        <td className="px-3 py-2.5">
                          <span className="block truncate text-[12.5px] font-semibold" title={test.name}>{test.name}</span>
                          <span className="block truncate text-[11px] text-[var(--text-tertiary)]">{projectId ? "" : `${test.projectName} · `}{test.suite}</span>
                        </td>
                        <td className="px-3 py-2.5"><SideCell side={test.a} /></td>
                        <td className="px-3 py-2.5"><SideCell side={test.b} /></td>
                        <td className="px-2 py-2.5 text-[var(--text-quaternary)]" title="Open test history"><History size={14} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
